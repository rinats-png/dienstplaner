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

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const START_MS = Date.parse("2027-05-01T08:00:00.000Z");

let wurzel, zustand, store, handler, datenHandler, EZ, B, K, sitzungAnlegen, PREISE, RECHTE;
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
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  PREISE = await import("../server/lib/preise.mjs");
  RECHTE = await import("../server/lib/rechte.mjs");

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

async function tokenFuer({ raum, mandantId, personId, rolle, name, zweifaktor = true, extra = {} }) {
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
      ...(rolle === "betreiber" ? { konto: `w62-bt-${nr}` } : {}),
      ...(zweifaktor ? { zweifaktor: true } : {}),
      ...extra,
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
    const preiseNachUebergabe = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tBetreiber });
    expect(preiseNachUebergabe.status).toBe(403);
    expect(preiseNachUebergabe.beendetGrund).toBe("uebergeben");

    // Übernahme mit offenen Fehlern → 409 KONFLIKTE_OFFEN (mit gültigen Hashes)
    const detailVorKonflikt = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKundeA });
    const blockiert = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: {
        id,
        entwurfsHash: detailVorKonflikt.vorgang.entwurfsHash,
        vorschauHash: detailVorKonflikt.vorgang.vorschauHash,
      },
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
      rumpf: {
        id,
        entwurfsHash: r12.vorgang.entwurfsHash,
        vorschauHash: r12.vorgang.vorschauHash,
      },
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
      rumpf: {
        id,
        entwurfsHash: r12.vorgang.entwurfsHash,
        vorschauHash: r12.vorgang.vorschauHash,
      },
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
      "originaluploads_entfernt",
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

    const preiseAbgelaufen = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tBetreiber });
    expect(preiseAbgelaufen.status).toBe(403);
    expect(preiseAbgelaufen.code).toBe("ZUGRIFF_ABGELAUFEN");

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
    const m98 = {
      ...mandantBasis("m-s", "Schwellen GmbH", {
        tarif: "basis",
        personen: Array.from({ length: 98 }, (_, i) => person(`x-${i}`, `S${i}`, "V", `N${i}`, `n${i}@x.example`)),
      }),
      preisversion: "2026-12-19",
    };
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
    expect(p100.empfehlungRechnung?.gesamt).toBe(199);
    expect(p100.schwellenHinweise.some((h) => h.schwelle === 100)).toBe(true);

    const neu410 = Array.from({ length: 410 }, (_, i) => ({
      key: `p${i + 1}`,
      rolle: "mitarbeiter",
      standort: "Hauptsitz",
      ausgeschlossen: false,
    }));
    const p500 = EZ.preisAuswirkungBerechnen({ personal: neu410, rollenEntwurf: {} }, m98, START_MS);
    expect(p500.mitarbeiter.nachher).toBe(508);
    expect(p500.tarifEmpfehlung).toBe("individuell");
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

describe("EXT-P0-02b — Kanonische Tarifempfehlung, Zukunfts-Eintritt & Standort-Hinweis", () => {
  const DEZ_2026_MS = Date.parse("2026-12-20T09:00:00.000Z");

  function mandant1219(id, { tarif = "pro", standorte = [{ id: "s1", name: "Hauptsitz" }], personen = [], pakete = [], paketZustimmungen = [], preisgestaltung = {} } = {}) {
    return {
      id,
      name: `Betrieb ${id}`,
      branche: "sicherheit",
      tarif,
      preisversion: "2026-12-19",
      preisversionZustimmungen: [],
      pakete,
      paketZustimmungen,
      preisgestaltung,
      standorte,
      einheiten: standorte.map((s, i) => ({ id: `e${i + 1}`, name: `Einheit ${i + 1}`, versatzTage: 0, standortId: s.id })),
      personen,
      plan: {},
      schichtmodelle: [],
    };
  }

  const maListe = (anzahl, einheitId = "e1", prefix = "ma") =>
    Array.from({ length: anzahl }, (_, i) => ({
      id: `${prefix}-${i + 1}`,
      personalnummer: `${prefix}-${i + 1}`,
      vorname: "V",
      nachname: `N${i + 1}`,
      email: `${prefix}${i + 1}@example.invalid`,
      rolle: "mitarbeiter",
      status: "aktiv",
      einheitId,
      eintritt: "2025-01-01",
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId }],
    }));

  it("Business (1 Standort) 200 → 201 MA empfiehlt Enterprise 379 € über passenderTarif", () => {
    const m = mandant1219("m-200", { tarif: "pro", personen: maListe(200) });
    const erg = EZ.preisAuswirkungBerechnen(
      { personal: [{ key: "p1", rolle: "mitarbeiter", standort: "Hauptsitz", ausgeschlossen: false }], rollenEntwurf: {} },
      m,
      DEZ_2026_MS,
    );
    expect(erg.mitarbeiter.vorher).toBe(200);
    expect(erg.mitarbeiter.neu).toBe(1);
    expect(erg.mitarbeiter.nachher).toBe(201);
    expect(erg.vorher.gesamt).toBe(199);
    expect(erg.tarifEmpfehlung).toBe("enterprise");
    expect(erg.empfehlungRechnung?.gesamt).toBe(379);
  });

  it("Business (2 Standorte) 101 + 50 MA empfiehlt Enterprise 379 € wegen Standortgrenze", () => {
    const m = mandant1219("m-101-50", {
      tarif: "pro",
      standorte: [{ id: "s1", name: "Hauptsitz" }, { id: "s2", name: "Nord" }],
      personen: [...maListe(100, "e1", "a"), ...maListe(50, "e2", "b")],
    });
    const erg = EZ.preisAuswirkungBerechnen(
      { personal: [{ key: "p1", rolle: "mitarbeiter", standort: "Hauptsitz", ausgeschlossen: false }], rollenEntwurf: {} },
      m,
      DEZ_2026_MS,
    );
    expect(erg.mitarbeiter.nachher).toBe(151);
    expect(erg.standorte.nachher).toBe(2);
    expect(erg.tarifEmpfehlung).toBe("enterprise");
    expect(erg.empfehlungRechnung?.gesamt).toBe(379);
  });

  it("Enterprise 500 aktive MA + künftiger Eintritt (2027-03-01) bleibt Enterprise 379 € ohne Vorabzählung", () => {
    const m = mandant1219("m-500-fut", { tarif: "enterprise", personen: maListe(500) });
    const erg = EZ.preisAuswirkungBerechnen(
      {
        personal: [{ key: "p1", rolle: "mitarbeiter", standort: "Hauptsitz", eintritt: "2027-03-01", ausgeschlossen: false }],
        rollenEntwurf: {},
      },
      m,
      DEZ_2026_MS,
    );
    expect(erg.mitarbeiter.vorher).toBe(500);
    expect(erg.mitarbeiter.neu).toBe(0);
    expect(erg.mitarbeiter.nachher).toBe(500);
    expect(erg.tarifEmpfehlung).toBe("enterprise");
    expect(erg.nachher.gesamt).toBe(379);
    expect(erg.nachher.individuellesAngebot).toBe(false);
  });

  it("Enterprise Klinik+Pflege+Sicherheit+Industrie: 508 € mit inklusivPakete [sicherheit, industrie], 438 € ohne Wahl", () => {
    const pakete = ["klinik", "pflege", "sicherheit", "industrie"];
    const zustimmungen = [
      { paket: "klinik", preis: 129, datum: "2026-11-15", von: "LT", intervall: "monatlich" },
      { paket: "pflege", preis: 39, datum: "2026-11-15", von: "LT", intervall: "monatlich" },
      { paket: "sicherheit", preis: 79, datum: "2026-11-15", von: "LT", intervall: "monatlich" },
      { paket: "industrie", preis: 59, datum: "2026-11-15", von: "LT", intervall: "monatlich" },
    ];
    const mMit = mandant1219("m-ent-wahl", {
      tarif: "enterprise",
      pakete,
      paketZustimmungen: zustimmungen,
      preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] },
    });
    const mOhne = mandant1219("m-ent-auto", {
      tarif: "enterprise",
      pakete,
      paketZustimmungen: zustimmungen,
    });
    expect(EZ.preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mMit, DEZ_2026_MS).nachher.gesamt).toBe(508);
    expect(EZ.preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mOhne, DEZ_2026_MS).nachher.gesamt).toBe(438);
  });

  it("liefert expliziten zuordnungsHinweis bei fehlender/unklarer Standortzuordnung (Default Hauptsitz)", () => {
    const m = mandant1219("m-hinweis", { tarif: "basis", personen: maListe(5) });
    const ohneStandort = EZ.preisAuswirkungBerechnen(
      { personal: [{ key: "p1", rolle: "mitarbeiter", standort: "", ausgeschlossen: false }], rollenEntwurf: {} },
      m,
      DEZ_2026_MS,
    );
    expect(ohneStandort.standorte.nachher).toBe(1);
    expect(ohneStandort.zuordnungsHinweis).toMatch(/Hauptsitz/);
    expect(ohneStandort.schwellenHinweise.some((h) => h.schwelle === "standortzuordnung")).toBe(true);

    const mitStandort = EZ.preisAuswirkungBerechnen(
      { personal: [{ key: "p1", rolle: "mitarbeiter", standort: "Hauptsitz", ausgeschlossen: false }], rollenEntwurf: {} },
      m,
      DEZ_2026_MS,
    );
    expect(mitStandort.zuordnungsHinweis).toBeNull();
  });
});

describe("EXT-P0-06 — Vollmacht, Hash-Bindung, Absturzsicherheit, Races & 30-Tage-Vorschau", () => {
  it("erzwingt verifizierte Inhaberschaft oder explizite einrichtungsvollmacht (403 VOLLMACHT_ERFORDERLICH)", async () => {
    const raum = "raum-w62-vollmacht";
    const m = mandantBasis("m-v", "Vollmacht GmbH", {
      tarif: "basis",
      personen: [
        person("owner-1", "3001", "Olga", "Inhaberin", "olga@vollmacht.example", "leitung"),
        person("lt-2", "3002", "Lutz", "Zweitleitung", "lutz@vollmacht.example", "leitung"),
        { ...person("lt-v", "3003", "Vera", "Vollmacht", "vera@vollmacht.example", "leitung"), einrichtungsvollmacht: true },
        person("k-legacy", "3004", "Karl", "Kunde", "karl@vollmacht.example", "kunde"),
      ],
    });
    m.inhaberId = "owner-1";
    await B.bestandSchreiben(store, raum, { mandanten: [m] }, { durch: "Test-Setup" });

    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Vollmacht" });
    const tOwner = await tokenFuer({ raum, mandantId: "m-v", personId: "owner-1", rolle: "leitung", name: "Olga Inhaberin" });
    const tOhneVollmacht = await tokenFuer({ raum, mandantId: "m-v", personId: "lt-2", rolle: "leitung", name: "Lutz Zweitleitung" });
    const tMitVollmacht = await tokenFuer({ raum, mandantId: "m-v", personId: "lt-v", rolle: "leitung", name: "Vera Vollmacht" });
    const tKundeOhne = await tokenFuer({ raum, mandantId: "m-v", personId: "k-legacy", rolle: "kunde", name: "Karl Kunde" });
    const tUngebunden = await tokenFuer({ raum, mandantId: "m-v", personId: null, rolle: "leitung", name: "Ungebunden" });

    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum, mandantId: "m-v", grund: "Vollmacht-Prüfung" },
    });
    expect(anf.status).toBe(201);
    const id = anf.vorgang.id;

    // Nicht-Inhaber mit org.edit ohne Vollmacht -> 403 VOLLMACHT_ERFORDERLICH
    for (const [label, tok] of [
      ["zweite Leitung", tOhneVollmacht],
      ["Altrolle kunde", tKundeOhne],
      ["ungebundene Leitung", tUngebunden],
    ]) {
      const dec = await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tok, rumpf: { id, zustimmen: true } });
      expect(dec.status, label).toBe(403);
      expect(dec.code, label).toBe("VOLLMACHT_ERFORDERLICH");
    }

    // Verifizierter Inhaber darf zustimmen
    const okOwner = await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tOwner, rumpf: { id, zustimmen: true } });
    expect(okOwner.status).toBe(200);

    // Upload + Übergabe durch Betreiber
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;einheit;standort\n4001;Tim;Test;tim@vollmacht.example;Wachdienst;Hauptsitz" },
    });
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    const det = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tOwner });
    // Nicht-Inhaber ohne Vollmacht darf weder übernehmen noch widerrufen
    for (const [pfad, rumpf] of [
      ["/api/einrichtungszugriff/uebernehmen", { id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash }],
      ["/api/einrichtungszugriff/widerrufen", { id, grund: "Unbefugt" }],
    ]) {
      const verweigert = await anfrage(pfad, { methode: "POST", token: tOhneVollmacht, rumpf });
      expect(verweigert.status).toBe(403);
      expect(verweigert.code).toBe("VOLLMACHT_ERFORDERLICH");
    }

    // Ausdrückliche einrichtungsvollmacht: true darf übernehmen
    const okVollmacht = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tMitVollmacht,
      rumpf: { id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash },
    });
    expect(okVollmacht.status).toBe(200);

    // erstleitung-marke ohne inhaberId bindet ebenfalls an Erstleitung
    const raumErst = "raum-w62-erst";
    await B.bestandSchreiben(store, raumErst, {
      mandanten: [mandantBasis("m-e", "Erstleitung GmbH", {
        personen: [
          person("el-1", "5001", "Erste", "Leitung", "el1@erst.example", "leitung"),
          person("el-2", "5002", "Zweite", "Leitung", "el2@erst.example", "leitung"),
        ],
      })],
    }, { durch: "Test-Setup" });
    await store.setJSON(`erstleitung-marke:${raumErst}:m-e`, { personId: "el-1", am: "2026-01-01T00:00:00.000Z" });
    const tEl1 = await tokenFuer({ raum: raumErst, mandantId: "m-e", personId: "el-1", rolle: "leitung", name: "Erste Leitung" });
    const tEl2 = await tokenFuer({ raum: raumErst, mandantId: "m-e", personId: "el-2", rolle: "leitung", name: "Zweite Leitung" });
    const anfE = await anfrage("/api/einrichtungszugriff/anfragen", { methode: "POST", token: tBetreiber, rumpf: { raum: raumErst, mandantId: "m-e", grund: "Erstleitung-Test" } });
    const blockEl2 = await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tEl2, rumpf: { id: anfE.vorgang.id, zustimmen: true } });
    expect(blockEl2.status).toBe(403);
    expect(blockEl2.code).toBe("VOLLMACHT_ERFORDERLICH");
    const okEl1 = await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tEl1, rumpf: { id: anfE.vorgang.id, zustimmen: true } });
    expect(okEl1.status).toBe(200);
  });

  it("weist fehlende/veraltete entwurfsHash und vorschauHash fail-closed mit 409 ENTWURF_VERALTET ab", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Hash" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });
    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Hash-Bindung" },
    });
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;einheit;standort\n6101;Hannah;Hash;hannah@alpha.example;Wachdienst;Hauptsitz" },
    });
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    const det1 = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKundeA });
    expect(det1.vorgang.entwurfsHash).toMatch(/^[a-f0-9]{64}$/);
    expect(det1.vorgang.vorschauHash).toMatch(/^[a-f0-9]{64}$/);

    // Fehlende Hashes -> 409 ENTWURF_VERALTET
    const ohneHash = await anfrage("/api/einrichtungszugriff/uebernehmen", { methode: "POST", token: tKundeA, rumpf: { id } });
    expect(ohneHash.status).toBe(409);
    expect(ohneHash.code).toBe("ENTWURF_VERALTET");

    // Falscher entwurfsHash -> 409 ENTWURF_VERALTET
    const falschEntw = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, entwurfsHash: "0".repeat(64), vorschauHash: det1.vorgang.vorschauHash },
    });
    expect(falschEntw.status).toBe(409);
    expect(falschEntw.code).toBe("ENTWURF_VERALTET");

    // Änderung in Tab 2 macht entwurfsHash von Tab 1 ungültig -> 409 ENTWURF_VERALTET
    await anfrage("/api/einrichtungszugriff/bearbeiten", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, personalAenderungen: [{ key: "p1", rolle: "planer" }] },
    });
    const staleEntw = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, entwurfsHash: det1.vorgang.entwurfsHash, vorschauHash: det1.vorgang.vorschauHash },
    });
    expect(staleEntw.status).toBe(409);
    expect(staleEntw.code).toBe("ENTWURF_VERALTET");

    // Falscher vorschauHash trotz aktuellem entwurfsHash -> 409 ENTWURF_VERALTET
    const det2 = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKundeA });
    const staleVorschau = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, entwurfsHash: det2.vorgang.entwurfsHash, vorschauHash: "f".repeat(64) },
    });
    expect(staleVorschau.status).toBe(409);
    expect(staleVorschau.code).toBe("ENTWURF_VERALTET");

    // 2-Tab Doppelklick mit aktuellem Hash -> genau 1x 200, 1x 409 BEREITS_UEBERNOMMEN, 0 Dubletten
    const [tab1, tab2] = await Promise.all([
      anfrage("/api/einrichtungszugriff/uebernehmen", {
        methode: "POST",
        token: tKundeA,
        rumpf: { id, entwurfsHash: det2.vorgang.entwurfsHash, vorschauHash: det2.vorgang.vorschauHash },
      }),
      anfrage("/api/einrichtungszugriff/uebernehmen", {
        methode: "POST",
        token: tKundeA,
        rumpf: { id, entwurfsHash: det2.vorgang.entwurfsHash, vorschauHash: det2.vorgang.vorschauHash },
      }),
    ]);
    const codes = [tab1.status, tab2.status].sort((a, b) => a - b);
    expect(codes).toEqual([200, 409]);
    const verlierer = tab1.status === 409 ? tab1 : tab2;
    expect(verlierer.code).toBe("BEREITS_UEBERNOMMEN");
    const bestand = await B.bestandLesenStreng(store, RAUM_A);
    expect(bestand.bestand.mandanten[0].personen.filter((p) => p.personalnummer === "6101")).toHaveLength(1);
    expect(bestand.bestand.mandanten[0].einrichtungsUebernahmen.some((u) => u.vorgangId === id && u.entwurfsHash === det2.vorgang.entwurfsHash)).toBe(true);
  });

  it("finalisiert nach simuliertem Absturz zwischen bestandSchreiben und vorgangSpeichern ohne Dubletten", async () => {
    const raum = "raum-w62-crash";
    await B.bestandSchreiben(store, raum, {
      mandanten: [mandantBasis("m-c", "Crash GmbH", {
        personen: [person("cl-1", "7001", "Cora", "Leitung", "cora@crash.example", "leitung")],
      })],
    }, { durch: "Test-Setup" });
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Crash" });
    const tKunde = await tokenFuer({ raum, mandantId: "m-c", personId: "cl-1", rolle: "leitung", name: "Cora Leitung" });

    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum, mandantId: "m-c", grund: "Crash-Recovery" },
    });
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;einheit;standort\n7101;Chris;Crash;chris@crash.example;Wachdienst;Hauptsitz" },
    });
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    const det = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKunde });
    // Simuliere Crash: Bestand enthält bereits Person + einrichtungsUebernahmen, Vorgang steht aber noch auf "uebergeben"
    const gelesen = await B.bestandLesenStreng(store, raum);
    const kopie = JSON.parse(JSON.stringify(gelesen.bestand));
    kopie.mandanten[0].personen.push({
      id: "p-bereits-da",
      personalnummer: "7101",
      vorname: "Chris",
      nachname: "Crash",
      email: "chris@crash.example",
      rolle: "mitarbeiter",
      einheitId: "e1",
      eintritt: "2027-05-01",
      zugehoerigkeit: [{ ab: "2027-05-01", einheitId: "e1" }],
    });
    kopie.mandanten[0].einrichtungsUebernahmen = [{
      vorgangId: id,
      entwurfsHash: det.vorgang.entwurfsHash,
      vorschauHash: det.vorgang.vorschauHash,
      zeit: new Date(START_MS).toISOString(),
      ergebnis: { personenAngelegt: 1, personenAktualisiert: 0, schichtplaeneAngelegt: 0, einheitenAngelegt: 0, uebersprungen: 0 },
    }];
    await B.bestandSchreiben(store, raum, kopie, { durch: "Crash-Simulation", erwarteterStand: gelesen.stand });

    const recovery = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKunde,
      rumpf: { id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash },
    });
    expect(recovery.status).toBe(200);
    expect(recovery.wiederhergestellt).toBe(true);
    expect(recovery.vorgang.status).toBe("uebernommen");
    const bestandNach = await B.bestandLesenStreng(store, raum);
    expect(bestandNach.bestand.mandanten[0].personen.filter((p) => p.personalnummer === "7101")).toHaveLength(1);

    const retry = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKunde,
      rumpf: { id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash },
    });
    expect(retry.status).toBe(409);
    expect(retry.code).toBe("BEREITS_UEBERNOMMEN");
  });

  it("sperrt alte /preise-Links, Tab-2-Zugriffe und laufende Betreiber-Uploads sofort nach Widerruf/Ablauf", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Race" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });
    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Link- & Inflight-Test" },
    });
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id, zustimmen: true } });

    // Zuvor geladener /preise-Link funktioniert solange Zugriff aktiv ist
    const preiseAktiv = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tBetreiber });
    expect(preiseAktiv.status).toBe(200);

    // Verzögerter Upload (In-Flight-Body) startet vor Widerruf, sendet Body erst nach Widerruf
    let bodyFreigeben;
    const bodyPromise = new Promise((resolve) => { bodyFreigeben = resolve; });
    const encoder = new TextEncoder();
    const slowStream = new ReadableStream({
      async start(controller) {
        await bodyPromise;
        controller.enqueue(encoder.encode(JSON.stringify({
          id,
          format: "csv",
          inhalt: "personalnummer;vorname;nachname;email;einheit\n9501;Spaet;Upload;spaet@alpha.example;Wachdienst",
        })));
        controller.close();
      },
    });
    nr += 1;
    const inflightPromise = handler(new Request(`http://${WIRT}/api/einrichtungszugriff/personal`, {
      method: "POST",
      headers: {
        host: WIRT,
        origin: `http://${WIRT}`,
        "content-type": "application/json",
        authorization: `Bearer ${tBetreiber}`,
        "x-forwarded-for": `10.62.99.${nr % 250}`,
      },
      body: slowStream,
      duplex: "half",
    }), {});

    const wid = await anfrage("/api/einrichtungszugriff/widerrufen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, grund: "Sofort widerrufen während Upload" },
    });
    expect(wid.status).toBe(200);
    bodyFreigeben();
    const inflightRes = await inflightPromise;
    expect(inflightRes.status).toBe(403);
    const inflightJson = await inflightRes.json();
    expect(inflightJson.code).toBe("ZUGRIFF_WIDERRUFEN");

    // Alter /preise-Link in Tab 2 -> sofort 403; /detail verbirgt Rohdaten & Preisvorschau
    const preiseNach = await anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tBetreiber });
    expect(preiseNach.status).toBe(403);
    const detNach = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tBetreiber });
    expect(detNach.status).toBe(200);
    expect(detNach.vorgang.rohdatenVerborgen).toBe(true);
    expect(detNach.vorgang.personal).toEqual([]);
    expect(detNach.vorgang.preisVorschau).toBeNull();
  });

  it("30-Tage-Bereinigung bleibt reine Vorschau solange LOESCHWIRKUNG_FREIGEGEBEN=false (0 Löschungen)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Cleanup" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const alt = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Alt 31 Tage" },
    });
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id: alt.vorgang.id, zustimmen: false } });

    uhrMs = START_MS + 2 * 86400_000;
    const jung = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Jung 29 Tage" },
    });
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id: jung.vorgang.id, zustimmen: false } });

    const pruefMs = START_MS + 31 * 86400_000;
    const vorschau = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: pruefMs, fristTage: 30 });
    expect(vorschau.modus).toBe("vorschau");
    expect(vorschau.loeschwirkungFreigegeben).toBe(false);
    expect(vorschau.geloescht).toBe(0);
    expect(vorschau.kandidaten).toContain(alt.vorgang.id);
    expect(vorschau.kandidaten).not.toContain(jung.vorgang.id);
    // Beide Datensätze bleiben unangetastet in der Ablage
    expect(await store.get(`einrichtungszugriff:${alt.vorgang.id}`, { type: "json" })).toBeTruthy();
    expect(await store.get(`einrichtungszugriff:${jung.vorgang.id}`, { type: "json" })).toBeTruthy();
  });
});

describe("EXT-SEC-LOCK — Schutz von inhaberId, einrichtungsUebernahmen & einrichtungsvollmacht", () => {
  async function datenAnfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.63.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await datenHandler(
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
    return { daten, status: res.status, roh: text };
  }

  it("sperrt inhaberId, einrichtungsUebernahmen und einrichtungsvollmacht in zusammenfuehren rollenübergreifend", () => {
    expect(RECHTE.VERTRAGSFELDER).toContain("inhaberId");
    expect(RECHTE.VERTRAGSFELDER).toContain("einrichtungsUebernahmen");

    const origUebernahmen = [{ vorgangId: "ez-orig", entwurfsHash: "a".repeat(64), vorschauHash: "b".repeat(64) }];
    const altMitFeldern = {
      version: 1,
      stand: 1,
      mandanten: [{
        ...mandantBasis("m-sec", "Lock GmbH", {
          personen: [
            person("owner-1", "8001", "Olga", "Owner", "olga@lock.example", "leitung"),
            person("lt-2", "8002", "Lutz", "Fremd", "lutz@lock.example", "leitung"),
            { ...person("lt-v", "8003", "Vera", "Vollmacht", "vera@lock.example", "leitung"), einrichtungsvollmacht: true },
            person("pl-1", "8004", "Paul", "Planer", "paul@lock.example", "planer"),
            person("sv-1", "8005", "Susi", "Schicht", "susi@lock.example", "subplaner"),
            person("ma-1", "8006", "Maja", "Mitarbeit", "maja@lock.example", "mitarbeiter"),
            person("br-1", "8007", "Bruno", "Rat", "bruno@lock.example", "betriebsrat"),
          ],
        }),
        inhaberId: "owner-1",
        einrichtungsUebernahmen: origUebernahmen,
      }],
    };
    const forgedUebernahmen = [{ vorgangId: "ez-forged", entwurfsHash: "f".repeat(64), vorschauHash: "f".repeat(64) }];
    const angriff = (basis) => {
      const kopie = JSON.parse(JSON.stringify(basis));
      const m = kopie.mandanten[0];
      m.inhaberId = "lt-2";
      m.einrichtungsUebernahmen = forgedUebernahmen;
      m.personen = m.personen.map((p) => (
        p.id === "lt-2" ? { ...p, einrichtungsvollmacht: true }
          : p.id === "lt-v" ? { ...p, einrichtungsvollmacht: false }
            : p
      ));
      return kopie;
    };

    // Nicht-Inhaber-Rollen dürfen keines der 3 Felder überschreiben oder entfernen (inkl. gleichzeitigem inhaberId-Spoofing)
    for (const sitzung of [
      { rolle: "leitung", person: "lt-2", mandantId: "m-sec", betrieb: 0 },
      { rolle: "kunde", person: "lt-2", mandantId: "m-sec", betrieb: 0 },
      { rolle: "planer", person: "pl-1", mandantId: "m-sec", betrieb: 0 },
    ]) {
      const res = RECHTE.zusammenfuehren(altMitFeldern, angriff(altMitFeldern), sitzung);
      expect(res.verweigert, sitzung.rolle).toBeUndefined();
      const m = res.mandanten[0];
      expect(m.inhaberId, `${sitzung.rolle}: inhaberId`).toBe("owner-1");
      expect(m.einrichtungsUebernahmen, `${sitzung.rolle}: einrichtungsUebernahmen`).toEqual(origUebernahmen);
      expect(m.personen.find((p) => p.id === "lt-2").einrichtungsvollmacht, `${sitzung.rolle}: lt-2`).toBeUndefined();
      expect(m.personen.find((p) => p.id === "lt-v").einrichtungsvollmacht, `${sitzung.rolle}: lt-v`).toBe(true);
    }

    // subplaner wird abgewiesen (403); mitarbeiter/betriebsrat lassen alle 3 Felder unverändert
    const svRes = RECHTE.zusammenfuehren(altMitFeldern, angriff(altMitFeldern), { rolle: "subplaner", person: "sv-1", mandantId: "m-sec", betrieb: 0 });
    expect(svRes.verweigert).toBeTruthy();

    const maRes = RECHTE.zusammenfuehren(altMitFeldern, angriff(altMitFeldern), { rolle: "mitarbeiter", person: "ma-1", mandantId: "m-sec", betrieb: 0 });
    expect(maRes.mandanten[0].inhaberId).toBe("owner-1");
    expect(maRes.mandanten[0].einrichtungsUebernahmen).toEqual(origUebernahmen);
    expect(maRes.mandanten[0].personen.find((p) => p.id === "lt-2").einrichtungsvollmacht).toBeUndefined();
    expect(maRes.mandanten[0].personen.find((p) => p.id === "lt-v").einrichtungsvollmacht).toBe(true);

    const brRes = RECHTE.zusammenfuehren(altMitFeldern, angriff(altMitFeldern), { rolle: "betriebsrat", person: "br-1", mandantId: "m-sec", betrieb: 0 });
    expect(brRes).toBeNull();

    // Wenn inhaberId / einrichtungsUebernahmen / einrichtungsvollmacht fehlen, werden sie für Nicht-Betreiber komplett entfernt
    const altOhneFelder = {
      version: 1,
      stand: 1,
      mandanten: [mandantBasis("m-sec-leer", "Leer GmbH", {
        personen: [
          person("el-1", "8101", "Erste", "Leitung", "el1@leer.example", "leitung"),
          person("el-2", "8102", "Zweite", "Leitung", "el2@leer.example", "leitung"),
        ],
      })],
    };
    const angriffOhne = JSON.parse(JSON.stringify(altOhneFelder));
    angriffOhne.mandanten[0].inhaberId = "el-2";
    angriffOhne.mandanten[0].einrichtungsUebernahmen = forgedUebernahmen;
    angriffOhne.mandanten[0].personen[1].einrichtungsvollmacht = true;

    const leerRes = RECHTE.zusammenfuehren(altOhneFelder, angriffOhne, { rolle: "leitung", person: "el-2", mandantId: "m-sec-leer", betrieb: 0 });
    expect(Object.prototype.hasOwnProperty.call(leerRes.mandanten[0], "inhaberId")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(leerRes.mandanten[0], "einrichtungsUebernahmen")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(leerRes.mandanten[0].personen[1], "einrichtungsvollmacht")).toBe(false);

    // Auch mit serverseitiger erstleitungPersonId darf nur die Erstleitung einrichtungsvollmacht setzen (nie inhaberId/einrichtungsUebernahmen)
    const erstFremd = RECHTE.zusammenfuehren(
      altOhneFelder,
      angriffOhne,
      { rolle: "leitung", person: "el-2", mandantId: "m-sec-leer", betrieb: 0 },
      { erstleitungPersonId: "el-1" }
    );
    expect(Object.prototype.hasOwnProperty.call(erstFremd.mandanten[0].personen[1], "einrichtungsvollmacht")).toBe(false);

    const erstOk = RECHTE.zusammenfuehren(
      altOhneFelder,
      angriffOhne,
      { rolle: "leitung", person: "el-1", mandantId: "m-sec-leer", betrieb: 0 },
      { erstleitungPersonId: "el-1" }
    );
    expect(Object.prototype.hasOwnProperty.call(erstOk.mandanten[0], "inhaberId")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(erstOk.mandanten[0], "einrichtungsUebernahmen")).toBe(false);
    expect(erstOk.mandanten[0].personen[1].einrichtungsvollmacht).toBe(true);

    // Verifizierter Inhaber darf einrichtungsvollmacht als Boolean setzen/entfernen, Nicht-Boolean bleibt wirkungslos,
    // Weglassen bei normalem Rundweg erhält den gespeicherten Stand; inhaberId & einrichtungsUebernahmen bleiben gesperrt
    const ownerRes = RECHTE.zusammenfuehren(
      altMitFeldern,
      angriff(altMitFeldern),
      { rolle: "leitung", person: "owner-1", mandantId: "m-sec", betrieb: 0 }
    );
    expect(ownerRes.mandanten[0].inhaberId).toBe("owner-1");
    expect(ownerRes.mandanten[0].einrichtungsUebernahmen).toEqual(origUebernahmen);
    expect(ownerRes.mandanten[0].personen.find((p) => p.id === "lt-2").einrichtungsvollmacht).toBe(true);
    expect(ownerRes.mandanten[0].personen.find((p) => p.id === "lt-v").einrichtungsvollmacht).toBe(false);

    const ownerNichtBool = JSON.parse(JSON.stringify(altMitFeldern));
    ownerNichtBool.mandanten[0].personen.find((p) => p.id === "lt-2").einrichtungsvollmacht = "ja";
    const ownerNichtBoolRes = RECHTE.zusammenfuehren(
      altMitFeldern,
      ownerNichtBool,
      { rolle: "leitung", person: "owner-1", mandantId: "m-sec", betrieb: 0 }
    );
    expect(Object.prototype.hasOwnProperty.call(ownerNichtBoolRes.mandanten[0].personen.find((p) => p.id === "lt-2"), "einrichtungsvollmacht")).toBe(false);
    expect(ownerNichtBoolRes.mandanten[0].personen.find((p) => p.id === "lt-v").einrichtungsvollmacht).toBe(true);

    const ownerNull = JSON.parse(JSON.stringify(altMitFeldern));
    ownerNull.mandanten[0].personen.find((p) => p.id === "lt-v").einrichtungsvollmacht = null;
    const ownerNullRes = RECHTE.zusammenfuehren(
      altMitFeldern,
      ownerNull,
      { rolle: "leitung", person: "owner-1", mandantId: "m-sec", betrieb: 0 }
    );
    expect(Object.prototype.hasOwnProperty.call(ownerNullRes.mandanten[0].personen.find((p) => p.id === "lt-v"), "einrichtungsvollmacht")).toBe(false);

    // Betreiber darf einrichtungsUebernahmen weder an bestehenden noch an neuen Mandanten überschreiben/injizieren
    const btAngriff = JSON.parse(JSON.stringify(altMitFeldern));
    btAngriff.mandanten[0].einrichtungsUebernahmen = forgedUebernahmen;
    btAngriff.mandanten.push({
      ...mandantBasis("m-sec-neu", "Neu GmbH", { personen: [person("n-1", "9001", "Nina", "Neu", "nina@neu.example", "leitung")] }),
      preisversion: PREISE.AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [],
      einrichtungsUebernahmen: forgedUebernahmen,
    });
    const btRes = RECHTE.zusammenfuehren(altMitFeldern, btAngriff, { rolle: "betreiber" });
    expect(btRes.verweigert).toBeUndefined();
    expect(btRes.mandanten[0].einrichtungsUebernahmen).toEqual(origUebernahmen);
    expect(Object.prototype.hasOwnProperty.call(btRes.mandanten[1], "einrichtungsUebernahmen")).toBe(false);
  });

  it("verhindert Privilegieneskalation über HTTP PUT /api/bestand und ignoriert ?raum= auf GET /api/bestand", async () => {
    const raum = "raum-w62-put-lock";
    const origUebernahmen = [{ vorgangId: "ez-real", entwurfsHash: "c".repeat(64), vorschauHash: "d".repeat(64) }];
    const m = {
      ...mandantBasis("m-lock", "HTTP Lock GmbH", {
        tarif: "basis",
        personen: [
          person("owner-h", "8201", "Olga", "Inhaberin", "olga@lockhttp.example", "leitung"),
          person("lt-h", "8202", "Lutz", "Angreifer", "lutz@lockhttp.example", "leitung"),
          { ...person("lt-vh", "8203", "Vera", "Vollmacht", "vera@lockhttp.example", "leitung"), einrichtungsvollmacht: true },
        ],
      }),
      inhaberId: "owner-h",
      einrichtungsUebernahmen: origUebernahmen,
    };
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [m] }, { durch: "Test-Setup" });

    const tBetreiber = await tokenFuer({ raum, rolle: "betreiber", name: "BT Lock" });
    const tOwner = await tokenFuer({ raum, mandantId: "m-lock", personId: "owner-h", rolle: "leitung", name: "Olga Inhaberin" });
    const tAngreifer = await tokenFuer({ raum, mandantId: "m-lock", personId: "lt-h", rolle: "leitung", name: "Lutz Angreifer" });

    // GET /api/bestand?raum=<fremd> ignoriert das Query-Parameter strikt und liefert nur den eigenen Raum
    const getFremd = await datenAnfrage(`/api/bestand?raum=${RAUM_B}`, { token: tAngreifer });
    expect(getFremd.status).toBe(200);
    expect(getFremd.daten.bestand.mandanten).toHaveLength(1);
    expect(getFremd.daten.bestand.mandanten[0].id).toBe("m-lock");
    expect(getFremd.daten.bestand.mandanten.some((x) => x.id === "m-b")).toBe(false);
    expect(getFremd.roh).not.toContain("Südwacht Beta GmbH");
    expect(getFremd.roh).not.toContain("bernd.chef@beta.example");

    // Nicht-Inhaber-Leitung versucht per PUT /api/bestand inhaberId, einrichtungsUebernahmen und einrichtungsvollmacht zu fälschen
    const forged = JSON.parse(JSON.stringify(getFremd.daten.bestand));
    forged.mandanten[0].inhaberId = "lt-h";
    forged.mandanten[0].einrichtungsUebernahmen = [{ vorgangId: "ez-evil", entwurfsHash: "e".repeat(64), vorschauHash: "e".repeat(64) }];
    forged.mandanten[0].personen = forged.mandanten[0].personen.map((p) => (
      p.id === "lt-h" ? { ...p, einrichtungsvollmacht: true }
        : p.id === "lt-vh" ? { ...p, einrichtungsvollmacht: false }
          : p
    ));

    const putAngriff = await datenAnfrage("/api/bestand", {
      methode: "PUT",
      token: tAngreifer,
      rumpf: { bestand: forged, etag: getFremd.daten.etag },
    });
    expect(putAngriff.status).toBe(200);

    const nachAngriff = await B.bestandLesenStreng(store, raum);
    const mNach = nachAngriff.bestand.mandanten[0];
    expect(mNach.inhaberId).toBe("owner-h");
    expect(mNach.einrichtungsUebernahmen).toEqual(origUebernahmen);
    expect(mNach.personen.find((p) => p.id === "lt-h").einrichtungsvollmacht).toBeUndefined();
    expect(mNach.personen.find((p) => p.id === "lt-vh").einrichtungsvollmacht).toBe(true);

    // Nach dem versuchten PUT-Spoofing bleibt einrichtungszugriff/entscheiden weiter gesperrt (403 VOLLMACHT_ERFORDERLICH)
    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum, mandantId: "m-lock", grund: "Lock-Test" },
    });
    expect(anf.status).toBe(201);
    const blocked = await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tAngreifer,
      rumpf: { id: anf.vorgang.id, zustimmen: true },
    });
    expect(blocked.status).toBe(403);
    expect(blocked.code).toBe("VOLLMACHT_ERFORDERLICH");

    // Verifizierter Inhaber darf über PUT /api/bestand einrichtungsvollmacht erteilen, nicht aber inhaberId/einrichtungsUebernahmen ändern
    const getOwner = await datenAnfrage("/api/bestand", { token: tOwner });
    const ownerPut = JSON.parse(JSON.stringify(getOwner.daten.bestand));
    ownerPut.mandanten[0].inhaberId = "lt-h";
    ownerPut.mandanten[0].einrichtungsUebernahmen = [];
    ownerPut.mandanten[0].personen.find((p) => p.id === "lt-h").einrichtungsvollmacht = true;

    const putOwnerRes = await datenAnfrage("/api/bestand", {
      methode: "PUT",
      token: tOwner,
      rumpf: { bestand: ownerPut, etag: getOwner.daten.etag },
    });
    expect(putOwnerRes.status).toBe(200);

    const nachOwner = await B.bestandLesenStreng(store, raum);
    expect(nachOwner.bestand.mandanten[0].inhaberId).toBe("owner-h");
    expect(nachOwner.bestand.mandanten[0].einrichtungsUebernahmen).toEqual(origUebernahmen);
    expect(nachOwner.bestand.mandanten[0].personen.find((p) => p.id === "lt-h").einrichtungsvollmacht).toBe(true);

    // Betreiber darf einrichtungsUebernahmen auch über HTTP PUT /api/bestand nicht verändern
    const getBt = await datenAnfrage("/api/bestand", { token: tBetreiber });
    const btPut = JSON.parse(JSON.stringify(getBt.daten.bestand));
    btPut.mandanten[0].einrichtungsUebernahmen = [];
    const putBtRes = await datenAnfrage("/api/bestand", {
      methode: "PUT",
      token: tBetreiber,
      rumpf: { bestand: btPut, etag: getBt.daten.etag },
    });
    expect(putBtRes.status).toBe(200);
    const nachBt = await B.bestandLesenStreng(store, raum);
    expect(nachBt.bestand.mandanten[0].einrichtungsUebernahmen).toEqual(origUebernahmen);
  });
});

describe("FB5-01 & FB5-03 — Sonderflags, 2FA, Upload-Limit, Expiry-Race & PII-Bereinigung", () => {
  it("FB5-01: weist Sonderflags (demo/nurSicherung/intelligence/platzhalter), unbekannte Rollen und fehlende 2FA unter Pflicht ab", async () => {
    for (const [flag, erwartet] of [
      ["demo", 403],
      ["intelligence", 403],
      ["platzhalter", 403],
      ["nurSicherung", 401],
    ]) {
      const tBtFlag = await tokenFuer({ rolle: "betreiber", name: `BT ${flag}`, extra: { [flag]: true } });
      const resBt = await anfrage("/api/einrichtungszugriff/liste", { token: tBtFlag });
      expect(resBt.status, `betreiber mit ${flag}`).toBe(erwartet);
    }

    for (const flag of ["demo", "intelligence", "platzhalter"]) {
      const tKdFlag = await tokenFuer({
        raum: RAUM_A,
        mandantId: "m-a",
        personId: "lt-a",
        rolle: "leitung",
        name: `KD ${flag}`,
        extra: { [flag]: true },
      });
      const resKd = await anfrage("/api/einrichtungszugriff/liste", { token: tKdFlag });
      expect(resKd.status, `leitung mit ${flag}`).toBe(403);
    }

    const tUnbekannt = await tokenFuer({
      raum: RAUM_A,
      mandantId: "m-a",
      personId: "lt-a",
      rolle: "unbekannt",
      name: "Unbekannt",
    });
    expect((await anfrage("/api/einrichtungszugriff/liste", { token: tUnbekannt })).status).toBe(403);

    // Hochgestufte Leitungs-Sitzung (bei Anmeldung "mitarbeiter", im Bestand "leitung") ohne 2FA unter Pflicht
    const prevRollenPflicht = process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    const prevBtPflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    try {
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
      const tHochgestuft = await tokenFuer({
        raum: RAUM_A,
        mandantId: "m-a",
        personId: "lt-a",
        rolle: "mitarbeiter",
        name: "Hochgestuft Ohne 2FA",
        zweifaktor: false,
      });
      const rHoch = await anfrage("/api/einrichtungszugriff/liste", { token: tHochgestuft });
      expect(rHoch.status).toBe(401);
      expect(rHoch.code).toBe("ZWEITER_FAKTOR");
      expect(rHoch.zweifaktor).toBe("neu-anmelden");
      // Sitzung wurde beendet
      const rHochDanach = await anfrage("/api/einrichtungszugriff/liste", { token: tHochgestuft });
      expect(rHochDanach.status).toBe(401);
      expect(rHochDanach.code).toBe("NICHT_ANGEMELDET");

      // Betreiber ohne 2FA unter Betreiber-Pflicht (bereits in sitzungLesen terminiert -> 401 NICHT_ANGEMELDET)
      process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
      const tBtOhne2fa = await tokenFuer({
        rolle: "betreiber",
        name: "BT Ohne 2FA",
        zweifaktor: false,
      });
      const rBt = await anfrage("/api/einrichtungszugriff/liste", { token: tBtOhne2fa });
      expect(rBt.status).toBe(401);
      expect(rBt.code).toBe("NICHT_ANGEMELDET");
      delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      const rBtDanach = await anfrage("/api/einrichtungszugriff/liste", { token: tBtOhne2fa });
      expect(rBtDanach.status).toBe(401);
      expect(rBtDanach.code).toBe("NICHT_ANGEMELDET");
    } finally {
      if (prevRollenPflicht === undefined) delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      else process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = prevRollenPflicht;
      if (prevBtPflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = prevBtPflicht;
    }
  });

  it("FB5-03a: begrenzt /personal und /schichtplan über die zentrale Upload-Bremse (429 vor Body-Parsing)", async () => {
    const schutz = await import("../server/lib/schutz.mjs");
    const limit = schutz.GRENZEN["einrichtungszugriff-upload"].versuche;
    expect(limit).toBe(20);

    // Eigener Kennungs-Bucket über s.bestand (CENTRIC_QA_MODUS ist aus, also kein Raumzwang)
    const tBetreiberRl = await tokenFuer({ raum: "raum-w62-rl", rolle: "betreiber", name: "BT RateLimit" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiberRl,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Upload-Rate-Limit-Test" },
    });
    expect(anf.status).toBe(201);
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, zustimmen: true },
    });

    for (let i = 1; i <= limit; i++) {
      const r = await anfrage("/api/einrichtungszugriff/personal", {
        methode: "POST",
        token: tBetreiberRl,
        rumpf: { id, format: "csv", inhalt: `personalnummer;vorname;nachname;einheit\nRL${i};Test;User;Wachdienst` },
      });
      expect(r.status, `Upload ${i}`).toBe(200);
    }

    // 21. Upload auf /personal -> 429 mit retry-after
    nr += 1;
    const res429 = await handler(
      new Request(`http://${WIRT}/api/einrichtungszugriff/personal`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          "content-type": "application/json",
          authorization: `Bearer ${tBetreiberRl}`,
          "x-forwarded-for": `10.64.${Math.floor(nr / 250) % 250}.${nr % 250}`,
        },
        body: JSON.stringify({ id, format: "csv", inhalt: "a;b\n" + "x".repeat(EZ.MAX_UPLOAD_BYTES + 10) }),
      }),
      {}
    );
    expect(res429.status).toBe(429);
    expect(Number(res429.headers.get("retry-after"))).toBeGreaterThan(0);

    // /schichtplan teilt denselben Bucket -> ebenfalls 429
    const rSchicht = await anfrage("/api/einrichtungszugriff/schichtplan", {
      methode: "POST",
      token: tBetreiberRl,
      rumpf: { id, format: "json", inhalt: [{ personalnummer: "RL1", datum: "2027-05-03", dienst: "F" }] },
    });
    expect(rSchicht.status).toBe(429);
  });

  it("FB5-03b: verhindert doppelte zugriff_abgelaufen-Auditzeilen bei parallelen Anfragen (inkl. /liste)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT ExpiryRace" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "Expiry-Race-Test" },
    });
    expect(anf.status).toBe(201);
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id, zustimmen: true },
    });

    uhrMs = START_MS + EZ.MAX_DAUER_MS;
    const [l1, l2, d1, p1] = await Promise.all([
      anfrage("/api/einrichtungszugriff/liste", { token: tKundeA }),
      anfrage("/api/einrichtungszugriff/liste", { token: tBetreiber }),
      anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKundeA }),
      anfrage(`/api/einrichtungszugriff/preise?id=${id}`, { token: tBetreiber }),
    ]);
    expect(l1.status).toBe(200);
    expect(l2.status).toBe(200);
    expect(d1.status).toBe(200);
    expect(d1.vorgang.status).toBe("abgelaufen");
    expect(d1.vorgang.zugriffAktiv).toBe(false);
    expect(p1.status).toBe(403);
    expect(p1.code).toBe("ZUGRIFF_ABGELAUFEN");

    const audit = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKundeA });
    const ablaufEintraege = audit.audit.filter((e) => e.aktion === "zugriff_abgelaufen");
    expect(ablaufEintraege).toHaveLength(1);
  });

  it("FB5-03c: bereinigt Personal-/Plan-Entwürfe bei aktiviertem LOESCHWIRKUNG_FREIGEGEBEN real und idempotent", async () => {
    const tBetreiber = await tokenFuer({ raum: "raum-w62-pii", rolle: "betreiber", name: "BT PII" });
    const tKundeA = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    // Vorgang 1: 31 Tage alt, widerrufen mit echten Entwurfs-PII
    const alt = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "PII-Alt-31d" },
    });
    const altId = alt.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id: altId, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id: altId,
        format: "csv",
        dateiname: "geheim-personal.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit\nPNR-9988;Anna;Geheim;anna.geheim@alpha.example;Wachdienst",
      },
    });
    await anfrage("/api/einrichtungszugriff/schichtplan", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id: altId,
        format: "json",
        dateiname: "geheim-plan.json",
        inhalt: [{ personalnummer: "PNR-9988", datum: "2027-05-03", dienst: "N" }],
      },
    });
    await anfrage("/api/einrichtungszugriff/widerrufen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: altId, grund: "Testwiderruf" },
    });

    // Vorgang 2: 29 Tage alt, darf nicht bereinigt werden
    uhrMs = START_MS + 2 * 86400_000;
    const jung = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "PII-Jung-29d" },
    });
    const jungId = jung.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKundeA, rumpf: { id: jungId, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id: jungId,
        format: "csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit\nPNR-9977;Jung;Bleibt;jung.bleibt@alpha.example;Wachdienst",
      },
    });
    await anfrage("/api/einrichtungszugriff/widerrufen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: jungId, grund: "Jung" },
    });

    // Produktionskonstante bleibt zwingend false
    const regelOrig = await import("../server/lib/regelregister.mjs");
    expect(regelOrig.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);

    // Nur im isolierten Modul-Reload mit LOESCHWIRKUNG_FREIGEGEBEN=true prüfen (kein Bypass-Parameter im Produktivcode)
    let EZAktiv;
    try {
      vi.resetModules();
      vi.doMock("../server/lib/regelregister.mjs", () => ({
        LOESCHWIRKUNG_FREIGEGEBEN: true,
        loeschwirkungFreigegeben: () => true,
      }));
      EZAktiv = await import("../server/funktionen/einrichtungszugriff.mjs");
    } finally {
      vi.doUnmock("../server/lib/regelregister.mjs");
    }

    const pruefMs = START_MS + 31 * 86400_000;
    const erg1 = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: pruefMs, fristTage: 30 });
    expect(erg1.modus).toBe("aktiv");
    expect(erg1.loeschwirkungFreigegeben).toBe(true);
    expect(erg1.kandidaten).toContain(altId);
    expect(erg1.kandidaten).not.toContain(jungId);
    expect(erg1.geloescht).toBeGreaterThanOrEqual(1);

    const altRoh = await store.get(`einrichtungszugriff:${altId}`, { type: "json" });
    expect(altRoh.personal).toEqual([]);
    expect(altRoh.schichtplan).toEqual([]);
    expect(altRoh.rollenEntwurf).toEqual({});
    expect(altRoh.konflikte).toEqual([]);
    expect(altRoh.personalQuelle).toBeNull();
    expect(altRoh.schichtplanQuelle).toBeNull();
    expect(altRoh.ablehnungGrund).toBeNull();
    expect(altRoh.preisVorschau).toBeNull();
    expect(altRoh.beantragtVon).toBeNull();
    expect(altRoh.entschiedenVon).toBeNull();
    expect(altRoh.piiBereinigtAm).toBeTruthy();
    const altText = JSON.stringify(altRoh);
    expect(altText).not.toContain("anna.geheim@alpha.example");
    expect(altText).not.toContain("PNR-9988");
    expect(altText).not.toContain("geheim-personal.csv");
    expect(altText).not.toContain("geheim-plan.json");

    const jungRoh = await store.get(`einrichtungszugriff:${jungId}`, { type: "json" });
    expect(JSON.stringify(jungRoh)).toContain("jung.bleibt@alpha.example");

    // Idempotenz: zweiter Lauf bereinigt nichts mehr doppelt
    const erg2 = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: pruefMs, fristTage: 30 });
    expect(erg2.kandidaten).not.toContain(altId);
    expect(erg2.geloescht).toBe(0);

    const auditAlt = await anfrage(`/api/einrichtungszugriff/audit?id=${altId}`, { token: tKundeA });
    expect(auditAlt.status).toBe(200);
    expect(auditAlt.audit.filter((e) => e.aktion === "aufbewahrung_bereinigt")).toHaveLength(1);

    // Bearbeiten und Übernehmen nach Bereinigung -> 409 ENTWURF_BEREINIGT
    const detAlt = await anfrage(`/api/einrichtungszugriff/detail?id=${altId}`, { token: tKundeA });
    expect(detAlt.status).toBe(200);
    expect(detAlt.vorgang.personal).toEqual([]);
    expect(detAlt.vorgang.preisVorschau).toBeNull();
    const bearb = await anfrage("/api/einrichtungszugriff/bearbeiten", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: altId, personalAenderungen: [] },
    });
    expect(bearb.status).toBe(409);
    expect(bearb.code).toBe("ENTWURF_BEREINIGT");
    const uebern = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKundeA,
      rumpf: { id: altId, entwurfsHash: detAlt.vorgang.entwurfsHash, vorschauHash: detAlt.vorgang.vorschauHash },
    });
    expect(uebern.status).toBe(409);
    expect(uebern.code).toBe("ENTWURF_BEREINIGT");
  });

  it("W20: liefert 409 bei bestandSchreiben { ok: false, grund: 'konflikt' } und 503 bei sonstigem Fehler ohne Schein-Erfolg", async () => {
    const raum = "raum-w62-konflikt";
    await B.bestandSchreiben(store, raum, {
      mandanten: [mandantBasis("m-k", "Konflikt GmbH", {
        personen: [person("kl-1", "8001", "Kai", "Leitung", "kai@konflikt.example", "leitung")],
      })],
    }, { durch: "Test-Setup" });
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT Konflikt" });
    const tKunde = await tokenFuer({ raum, mandantId: "m-k", personId: "kl-1", rolle: "leitung", name: "Kai Leitung" });

    const anf = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum, mandantId: "m-k", grund: "Konflikt-Test" },
    });
    const id = anf.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;einheit;standort\n8101;Nina;Neu;nina@konflikt.example;Wachdienst;Hauptsitz" },
    });
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });
    const det = await anfrage(`/api/einrichtungszugriff/detail?id=${id}`, { token: tKunde });

    let simErgebnis = { ok: false, grund: "konflikt", streit: ["kern"] };
    vi.resetModules();
    vi.doMock("../server/lib/bestand.mjs", async () => {
      const echt = await vi.importActual("../server/lib/bestand.mjs");
      return {
        ...echt,
        bestandSchreiben: vi.fn(async () => simErgebnis),
      };
    });
    try {
      const ezMock = await import("../server/funktionen/einrichtungszugriff.mjs");
      ezMock._uhrSetzen(() => uhrMs);
      const aufrufMock = async (rumpf) => {
        const res = await ezMock.default(new Request(`http://${WIRT}/api/einrichtungszugriff/uebernehmen`, {
          method: "POST",
          headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${tKunde}` },
          body: JSON.stringify(rumpf),
        }));
        return { status: res.status, ...(await res.json()) };
      };

      const k = await aufrufMock({ id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash });
      expect(k.status).toBe(409);
      expect(k.code).toBe("BESTAND_KONFLIKT");

      const nachKonflikt = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(nachKonflikt.status).toBe("uebergeben");
      expect(nachKonflikt.uebernommenAm).toBeFalsy();
      const auditKonflikt = await store.get(`einrichtungszugriff:audit:${id}`, { type: "json" });
      expect(auditKonflikt.some((e) => e.aktion === "entwurf_uebernommen")).toBe(false);

      simErgebnis = { ok: false, grund: "schreibfehler" };
      const f = await aufrufMock({ id, entwurfsHash: det.vorgang.entwurfsHash, vorschauHash: det.vorgang.vorschauHash });
      expect(f.status).toBe(503);
      expect(f.code).toBe("SPEICHER_FEHLER");

      const nachFehler = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(nachFehler.status).toBe("uebergeben");
      const auditFehler = await store.get(`einrichtungszugriff:audit:${id}`, { type: "json" });
      expect(auditFehler.some((e) => e.aktion === "entwurf_uebernommen")).toBe(false);
    } finally {
      vi.doUnmock("../server/lib/bestand.mjs");
      vi.resetModules();
      EZ._uhrSetzen(() => uhrMs);
    }
  });
});

describe("P12 — Originaluploads entfernen, 30d-Inaktivität ohne Betreiberverlängerung & 7d-Erinnerung", () => {
  it("P12-a: entfernt Originaluploads und PII-Quellen sofort nach bestätigter Übernahme (Hash-Nachweis bleibt)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT P12a" });
    const tKunde = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "P12-a Upload-Bereinigung" },
    });
    const id = req.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    const pUp = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "csv",
        dateiname: "p12-anna-mueller-personal.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit;rolle\nPNR-1201;Anna;P12a;anna.p12a@alpha.example;Wachdienst;mitarbeiter",
      },
    });
    const sUp = await anfrage("/api/einrichtungszugriff/schichtplan", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "json",
        dateiname: "p12-geheim-plan.json",
        inhalt: [{ personalnummer: "PNR-1201", datum: "2027-06-02", dienst: "F" }],
      },
    });
    const pSha = pUp.vorgang.personalQuelle.sha256;
    const sSha = sUp.vorgang.schichtplanQuelle.sha256;

    const ueb = await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    // P2.3a: fehlgeschlagenes uebernehmen (409 falscher Hash) erhält alle Uploads vollständig
    const badTake = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKunde,
      rumpf: { id, entwurfsHash: "0".repeat(64), vorschauHash: ueb.vorgang.vorschauHash },
    });
    expect(badTake.status).toBe(409);
    expect(badTake.code).toBe("ENTWURF_VERALTET");
    const nachFehler = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(nachFehler.personal).toHaveLength(1);
    expect(nachFehler.schichtplan).toHaveLength(1);
    expect(nachFehler.personalQuelle.sha256).toBe(pSha);
    expect(nachFehler.schichtplanQuelle.sha256).toBe(sSha);
    expect(nachFehler.uploadsEntferntAm).toBeNull();

    const take = await anfrage("/api/einrichtungszugriff/uebernehmen", {
      methode: "POST",
      token: tKunde,
      rumpf: { id, entwurfsHash: ueb.vorgang.entwurfsHash, vorschauHash: ueb.vorgang.vorschauHash },
    });
    expect(take.status).toBe(200);
    expect(take.vorgang.status).toBe("uebernommen");
    expect(take.vorgang.uebernahmeErgebnis.personenAngelegt).toBe(1);
    expect(take.vorgang.uebernahmeErgebnis.schichtplaeneAngelegt).toBe(1);

    // Aktive Uploaddaten und Dateinamen sofort entfernt
    const roh = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(roh.personal).toEqual([]);
    expect(roh.schichtplan).toEqual([]);
    expect(roh.rollenEntwurf).toEqual({});
    expect(roh.konflikte).toEqual([]);
    expect(roh.personalQuelle).toBeNull();
    expect(roh.schichtplanQuelle).toBeNull();
    expect(roh.uploadsEntferntAm).toBeTruthy();
    expect(roh.uploadNachweis.personal).toMatchObject({ format: "csv", zeilen: 1, sha256: pSha });
    expect(roh.uploadNachweis.schichtplan).toMatchObject({ format: "json", zeilen: 1, sha256: sSha });
    expect(roh.uploadNachweis.personal.dateiname).toBeUndefined();
    expect(roh.uploadNachweis.schichtplan.dateiname).toBeUndefined();
    const rohText = JSON.stringify(roh);
    expect(rohText).not.toContain("anna.p12a@alpha.example");
    expect(rohText).not.toContain("p12-anna-mueller-personal.csv");
    expect(rohText).not.toContain("p12-geheim-plan.json");

    const audit = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKunde });
    const entferntEintraege = audit.audit.filter((e) => e.aktion === "originaluploads_entfernt");
    expect(entferntEintraege).toHaveLength(1);
    expect(entferntEintraege[0].pruefsummen).toEqual({ personal: pSha, schichtplan: sSha });
    expect(entferntEintraege[0].hinweis).toContain("uploadNachweis");
  });

  it("P12-a (P2.3b): Recovery-Pfad (wiederhergestellt: true) entfernt Uploads und protokolliert exakt 1× originaluploads_entfernt", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT P12rec" });
    const tKunde = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "P12-a Recovery" },
    });
    const id = req.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    const pUp = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "csv",
        dateiname: "p12-rec-personal.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit\nPNR-1299;Rec;P12;rec.p12@alpha.example;Wachdienst",
      },
    });
    const pSha = pUp.vorgang.personalQuelle.sha256;
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    // Simulierten Absturz nach bestandSchreiben herstellen
    const g = await B.bestandLesenStreng(store, RAUM_A);
    const kopie = JSON.parse(JSON.stringify(g.bestand));
    kopie.mandanten[0].einrichtungsUebernahmen = [
      ...(kopie.mandanten[0].einrichtungsUebernahmen || []),
      {
        vorgangId: id,
        zeit: new Date(START_MS).toISOString(),
        ergebnis: { personenAngelegt: 1, personenAktualisiert: 0, schichtplaeneAngelegt: 0, einheitenAngelegt: 0, uebersprungen: 0 },
      },
    ];
    await B.bestandSchreiben(store, RAUM_A, kopie, { durch: "Test-Recovery-Setup", erwarteterStand: g.stand });

    const rec = await anfrage("/api/einrichtungszugriff/uebernehmen", { methode: "POST", token: tKunde, rumpf: { id } });
    expect(rec.status).toBe(200);
    expect(rec.wiederhergestellt).toBe(true);
    expect(rec.vorgang.status).toBe("uebernommen");

    const roh = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(roh.personal).toEqual([]);
    expect(roh.personalQuelle).toBeNull();
    expect(roh.uploadsEntferntAm).toBeTruthy();
    expect(roh.uploadNachweis.personal.sha256).toBe(pSha);
    expect(JSON.stringify(roh)).not.toContain("rec.p12@alpha.example");
    expect(JSON.stringify(roh)).not.toContain("p12-rec-personal.csv");

    const doppelt = await anfrage("/api/einrichtungszugriff/uebernehmen", { methode: "POST", token: tKunde, rumpf: { id } });
    expect(doppelt.status).toBe(409);
    const audit = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKunde });
    const entfernt = audit.audit.filter((e) => e.aktion === "originaluploads_entfernt");
    expect(entfernt).toHaveLength(1);
    expect(entfernt[0].pruefsummen).toEqual({ personal: pSha });
  });

  it("P12-b/c: Betreiberaktivität verlängert 30d-Frist nicht; 7d-Erinnerung an Tag 23 idempotent; Vorschau ohne Löschung bei LOESCHWIRKUNG_FREIGEGEBEN=false", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT P12b" });
    const tKunde = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    uhrMs = START_MS;
    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "P12-b/c Offener Entwurf" },
    });
    const id = req.vorgang.id;
    const tag0Iso = new Date(START_MS).toISOString();
    expect(req.vorgang.letzteKundenAktivitaetAm).toBeNull();

    // Kunde genehmigt an Tag 0 -> Anker = Tag 0
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });

    // Betreiber arbeitet 3h später (Upload, Rollen, Übergabe) -> darf letzteKundenAktivitaetAm NICHT verschieben
    uhrMs = START_MS + 3 * 3600_000;
    const pRes = await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "csv",
        dateiname: "p12b-offen.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit\nPNR-1202;Offen;P12b;offen.p12b@alpha.example;Wachdienst",
      },
    });
    expect(pRes.vorgang.letzteKundenAktivitaetAm).toBe(tag0Iso);
    await anfrage("/api/einrichtungszugriff/rollen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { id, rollen: { [pRes.vorgang.personal[0].key]: "mitarbeiter" } },
    });
    const ueb = await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });
    expect(ueb.vorgang.letzteKundenAktivitaetAm).toBe(tag0Iso);

    // Zusätzliche spätere Betreiber-Aktualisierung an Tag 15 verlängert die Frist ebenfalls nicht
    const rohVor = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    rohVor.aktualisiertAm = new Date(START_MS + 15 * 86400_000).toISOString();
    await store.setJSON(`einrichtungszugriff:${id}`, rohVor);

    // Tag 22: noch keine Erinnerung, kein Kandidat
    const r22 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 22 * 86400_000, fristTage: 30 });
    expect(r22.erinnerungen).not.toContain(id);
    expect(r22.offeneKandidaten).not.toContain(id);

    // Tag 23: genau eine 7-Tage-Erinnerung, aktualisiertAm unverändert
    const r23 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 23 * 86400_000, fristTage: 30 });
    expect(r23.erinnerungen).toContain(id);
    expect(r23.offeneKandidaten).not.toContain(id);
    const nach23 = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(nach23.erinnerung7dAm).toBe(new Date(START_MS + 23 * 86400_000).toISOString());
    expect(nach23.erinnerung7dFristBis).toBe(new Date(START_MS + 30 * 86400_000).toISOString());
    expect(nach23.aktualisiertAm).toBe(new Date(START_MS + 15 * 86400_000).toISOString());

    // Tag 24: zweiter Lauf ist idempotent
    const r24 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 24 * 86400_000, fristTage: 30 });
    expect(r24.erinnerungen).not.toContain(id);
    const audit24 = await anfrage(`/api/einrichtungszugriff/audit?id=${id}`, { token: tKunde });
    expect(audit24.audit.filter((e) => e.aktion === "aufbewahrung_erinnerung_7d")).toHaveLength(1);

    // Tag 31 (LOESCHWIRKUNG_FREIGEGEBEN=false): nur Zählvorschau, 0 Löschungen
    const r31 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 31 * 86400_000, fristTage: 30 });
    expect(r31.modus).toBe("vorschau");
    expect(r31.loeschwirkungFreigegeben).toBe(false);
    expect(r31.geloescht).toBe(0);
    expect(r31.kandidaten).toContain(id);
    expect(r31.offeneKandidaten).toContain(id);
    const nochDa = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(JSON.stringify(nochDa)).toContain("offen.p12b@alpha.example");
  });

  it("P12-b: Kundenbearbeitung setzt 30d-Frist und 7d-Erinnerung zurück", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT P12c" });
    const tKunde = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    uhrMs = START_MS;
    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "P12-b Reset durch Kunde" },
    });
    const id = req.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    const ueb = await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });
    expect(ueb.status).toBe(200);

    // Erinnerung an Tag 23
    const r23 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 23 * 86400_000, fristTage: 30 });
    expect(r23.erinnerungen).toContain(id);

    // Kunde bearbeitet an Tag 25 -> Frist läuft neu ab Tag 25
    uhrMs = START_MS + 25 * 86400_000;
    const bearb = await anfrage("/api/einrichtungszugriff/bearbeiten", {
      methode: "POST",
      token: tKunde,
      rumpf: { id, personalAenderungen: [] },
    });
    expect(bearb.status).toBe(200);
    expect(bearb.vorgang.letzteKundenAktivitaetAm).toBe(new Date(START_MS + 25 * 86400_000).toISOString());
    expect(bearb.vorgang.erinnerung7dAm).toBeNull();

    // Tag 31 (6d nach Kundenaktivität): weder Erinnerung noch Kandidat
    const r31 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 31 * 86400_000, fristTage: 30 });
    expect(r31.erinnerungen).not.toContain(id);
    expect(r31.offeneKandidaten).not.toContain(id);

    // Tag 48 (23d nach Tag 25): neue Erinnerung für Tag 55
    const r48 = await EZ.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 48 * 86400_000, fristTage: 30 });
    expect(r48.erinnerungen).toContain(id);
    const nach48 = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
    expect(nach48.erinnerung7dFristBis).toBe(new Date(START_MS + 55 * 86400_000).toISOString());
  });

  it("P12-b (P2.1): löscht offene Entwürfe >30d erst nach 7d-Nachfrist (1. Lauf Erinnerung, 2. Lauf nach Nachfrist Bereinigung)", async () => {
    const tBetreiber = await tokenFuer({ rolle: "betreiber", name: "BT P12aktiv" });
    const tKunde = await tokenFuer({ raum: RAUM_A, mandantId: "m-a", personId: "lt-a", rolle: "leitung", name: "Clara Leitung" });

    uhrMs = START_MS;
    const req = await anfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { raum: RAUM_A, mandantId: "m-a", grund: "P12 aktiv" },
    });
    const id = req.vorgang.id;
    await anfrage("/api/einrichtungszugriff/entscheiden", { methode: "POST", token: tKunde, rumpf: { id, zustimmen: true } });
    await anfrage("/api/einrichtungszugriff/personal", {
      methode: "POST",
      token: tBetreiber,
      rumpf: {
        id,
        format: "csv",
        dateiname: "p12-offen-weg.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit\nPNR-1203;Weg;P12;weg.p12@alpha.example;Wachdienst",
      },
    });
    await anfrage("/api/einrichtungszugriff/uebergeben", { methode: "POST", token: tBetreiber, rumpf: { id } });

    try {
      let EZAktiv;
      try {
        vi.resetModules();
        vi.doMock("../server/lib/regelregister.mjs", () => ({
        LOESCHWIRKUNG_FREIGEGEBEN: true,
        loeschwirkungFreigegeben: () => true,
      }));
        EZAktiv = await import("../server/funktionen/einrichtungszugriff.mjs");
      } finally {
        vi.doUnmock("../server/lib/regelregister.mjs");
      }

      // 1. Lauf an Tag 31 ohne vorherige Erinnerung -> erst Erinnerung vormerken, NICHT sofort löschen!
      const erg1 = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 31 * 86400_000, fristTage: 30, erinnerungVorherTage: null });
      expect(erg1.modus).toBe("aktiv");
      expect(erg1.erinnerungVorherTage).toBe(7);
      expect(erg1.erinnerungen).toContain(id);
      expect(erg1.offeneKandidaten).not.toContain(id);
      expect(erg1.kandidaten).not.toContain(id);
      const nachErinn = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(nachErinn.status).toBe("uebergeben");
      expect(nachErinn.piiBereinigtAm).toBeFalsy();
      expect(nachErinn.erinnerung7dAm).toBe(new Date(START_MS + 31 * 86400_000).toISOString());
      expect(JSON.stringify(nachErinn)).toContain("weg.p12@alpha.example");

      // Während der 7d-Nachfrist (Tag 37, erst 6d nach Erinnerung): weiterhin nicht löschen
      const ergNachfrist = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 37 * 86400_000, fristTage: 30 });
      expect(ergNachfrist.offeneKandidaten).not.toContain(id);
      expect(ergNachfrist.kandidaten).not.toContain(id);
      const nachTag37 = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(nachTag37.piiBereinigtAm).toBeFalsy();

      // 2. Lauf nach Ablauf der 7d-Nachfrist (Tag 38 = 31 + 7): erst jetzt endgültig bereinigen
      const erg2 = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 38 * 86400_000, fristTage: 30 });
      expect(erg2.offeneKandidaten).toContain(id);
      expect(erg2.kandidaten).toContain(id);
      expect(erg2.geloescht).toBeGreaterThanOrEqual(1);

      const roh = await store.get(`einrichtungszugriff:${id}`, { type: "json" });
      expect(roh.status).toBe("abgelaufen");
      expect(roh.beendetGrund).toBe("inaktivitaet_30d");
      expect(roh.zugriffAktiv).toBe(false);
      expect(roh.personal).toEqual([]);
      expect(roh.personalQuelle).toBeNull();
      expect(roh.uploadNachweis).toBeNull();
      expect(roh.piiBereinigtAm).toBeTruthy();
      expect(JSON.stringify(roh)).not.toContain("weg.p12@alpha.example");
      expect(JSON.stringify(roh)).not.toContain("p12-offen-weg.csv");

      // Idempotenz: dritter Lauf ändert nichts mehr
      const erg3 = await EZAktiv.einrichtungsAufbewahrungPruefen(store, { ms: START_MS + 38 * 86400_000, fristTage: 30 });
      expect(erg3.offeneKandidaten).not.toContain(id);
      expect(erg3.geloescht).toBe(0);

      const regelOrig = await import("../server/lib/regelregister.mjs");
      expect(regelOrig.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    } finally {
      vi.resetModules();
      EZ._uhrSetzen(() => uhrMs);
    }
  });
});
