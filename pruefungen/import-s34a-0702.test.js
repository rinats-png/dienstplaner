/* ==========================================================================
   07.02 — Personalimport auf §-34a-Bewachungsbetrieb mit anker + zyklus

   Prüft:
   - E2E (CSV -> upload -> analyse -> vorschau -> uebernahme): Ein sicherheit-Mandant
     mit aktiviertem § 34a GewO, anker und Bewachungs-zyklus übernimmt eine neue
     Person ohne §-34a-Nachweis mit HTTP 200 (statt HTTP 500 INTERNE_PRUEFUNG),
     setzt s34aRuht: true / imSchichtdienst: false, bewahrt bestehende Nachrichten
     unverändert am Ende und hängt ausschließlich die servererzeugten
     n-s34a-*-Konfliktmitteilungen an aktive Leitung/Planung vorn an.
   - Fail-Closed (nurGeplant): Löschung, Änderung, Umordnung, falsche Struktur,
     falsche Person, fremder Empfänger, falsche Quelle, Duplikate oder angehängte
     Nachrichten werden weiterhin strikt mit "Feld nachrichten" abgewiesen.

   Aufruf: TZ=UTC npx vitest run pruefungen/import-s34a-0702.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { TITEL_MAX, TEXT_MAX } from "../server/lib/mitteilungen.mjs";
import { nurGeplant } from "../server/lib/import/uebernahme.mjs";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, imp, B, V, U, sitzungAnlegen;
let raumNr = 0, nr = 0;

const person = (id, rolle, einheit, mehr = {}) => ({
  id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  email: "", funktion: "Sicherheitskraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...mehr,
});

const ALT_MSG = Object.freeze({
  id: "n-alt-1",
  personId: "l1",
  art: "hinweis",
  titel: "Bestehende Mitteilung",
  text: "Muss unverändert erhalten bleiben.",
  ziel: "plan",
  zeit: "01.12.2026, 08:00:00",
  erstellt: "2026-12-01T07:00:00.000Z",
  gelesen: true,
  dringend: false,
});

const sicherheitsBetrieb = (id) => ({
  id,
  name: `Wachdienst ${id}`,
  branche: "sicherheit",
  status: "aktiv",
  anker: "2026-01-05",
  einheiten: [{ id: `${id}-e1`, name: "Objekt Nord", versatz: 0 }],
  standorte: [],
  zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Objektdienst", start: "06:00", ende: "14:00", pause: 30, s34a: "bewachung" }],
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, s34a: { aktiv: true } },
  personen: [
    person("l1", "leitung", "ALLE"),
    person("pl1", "planer", "ALLE"),
    person("l-alt", "leitung", "ALLE", { austritt: "2020-01-01" }),
    person("l-anon", "leitung", "ALLE", { anonym: true }),
  ],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [ALT_MSG],
  bestaetigungen: [],
});

async function anfrage(token, weg, { body, contentType = "application/json" } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.88.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    authorization: `Bearer ${token}`,
    "content-type": contentType,
  };
  const res = await imp(new Request(`http://${WIRT}/api/import/${weg}`, {
    method: "POST",
    headers,
    body: typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body),
  }), {});
  const daten = await res.json().catch(() => ({}));
  return { status: res.status, ...daten };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T10:00:00.000Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-imp-s34a-"));
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = randomBytes(24).toString("hex");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  U = await import("../server/lib/import/uebernahme.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_IMPORT_AKTIV;
  if (wurzel) await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
afterEach(() => { V._zuruecksetzen(); });

describe("07.02 Personalimport § 34a GewO (anker + zyklus)", () => {
  it("E2E CSV-Import ohne §-34a-Nachweis liefert 200, s34aRuht: true und servererzeugte n-s34a-Nachrichten", async () => {
    const raum = `s34a-imp-${++raumNr}`;
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [sicherheitsBetrieb("m1")] }, { durch: "Prüfung" });
    const { token } = await sitzungAnlegen(
      { bestand: raum, name: "Test LT", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null },
      2 * 3600 * 1000,
    );

    const csv = "Nachname;Vorname;Personalnummer;Einheit;Eintritt\nWachmann;Ada;S-1001;Objekt Nord;2026-01-05\n";
    const up = await anfrage(token, "upload", { body: csv, contentType: "application/octet-stream" });
    expect(up.status, JSON.stringify(up)).toBe(201);

    const an = await anfrage(token, "analyse", { body: { vorgang: up.vorgang } });
    expect(an.status, JSON.stringify(an)).toBe(200);

    const vo = await anfrage(token, "vorschau", { body: { vorgang: up.vorgang, zuordnung: an.zuordnung } });
    expect(vo.status, JSON.stringify(vo)).toBe(200);
    expect(vo.bereit).toBe(true);

    const ue = await anfrage(token, "uebernahme", {
      body: { vorgang: up.vorgang, zuordnung: an.zuordnung, bestaetigung: vo.bestaetigung },
    });
    expect(ue.status, JSON.stringify(ue)).toBe(200);
    expect(ue.ok).toBe(true);
    expect(ue.zaehler.neu).toBe(1);

    const nach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const ada = nach.personen.find((p) => p.personalnummer === "S-1001");
    expect(ada).toBeTruthy();
    expect(ada.s34aRuht).toBe(true);
    expect(ada.imSchichtdienst).toBe(false);

    // Bestehende Nachricht bleibt unverändert am Ende
    expect(nach.nachrichten[nach.nachrichten.length - 1]).toEqual(ALT_MSG);
    const neue = nach.nachrichten.slice(0, -1);
    expect(neue).toHaveLength(2);
    expect(neue.map((m) => m.personId).sort()).toEqual(["l1", "pl1"]);
    for (const m of neue) {
      expect(m.id).toMatch(new RegExp(`^n-s34a-${ada.id}-\\d{4}-\\d{2}-\\d{2}-${m.personId}$`));
      expect(m.art).toBe("planGeaendert");
      expect(m.titel).toBe("Bewachungsaufgabe ohne Nachweis nach § 34a GewO");
      expect(m.text).toContain("Ada Wachmann");
      expect(m.text).toContain("Nachweis fehlt: Die Person wurde ohne Schichtfolge angelegt.");
      expect(m.ziel).toBe("pruef");
      expect(m.gelesen).toBe(false);
      expect(m.dringend).toBe(true);
      expect(m.quelle).toEqual({ art: "schutzkonflikt", von: "l1" });
    }
  });
});

describe("07.02 nurGeplant Fail-Closed für nachrichten", () => {
  const heute = "2026-12-30";
  const baseAlt = () => ({
    id: "m1",
    personen: [
      person("l1", "leitung", "ALLE"),
      person("pl1", "planer", "ALLE"),
      person("l-alt", "leitung", "ALLE", { austritt: "2020-01-01" }),
      person("l-anon", "leitung", "ALLE", { anonym: true }),
      person("ma1", "mitarbeiter", "m1-e1"),
    ],
    einheiten: [{ id: "m1-e1", name: "Objekt Nord" }],
    standorte: [],
    qualifikationen: [],
    einstellungen: { s34a: { aktiv: true } },
    nachrichten: [ALT_MSG],
  });
  const basePlan = { aktualisieren: [], neueEinheiten: [], neueStandorte: [], neueQualifikationen: [] };
  const neuePersonId = "p-neu-1";
  const neuePerson = (extra = {}) => ({
    ...person(neuePersonId, "mitarbeiter", "m1-e1", { vorname: "Ada", nachname: "Wachmann" }),
    imSchichtdienst: false,
    s34aRuht: true,
    ...extra,
  });
  const s34aMsg = (empfaengerId = "l1", datum = heute, pid = neuePersonId, override = {}) => ({
    id: `n-s34a-${pid}-${datum}-${empfaengerId}`,
    personId: empfaengerId,
    art: "planGeaendert",
    titel: "Bewachungsaufgabe ohne Nachweis nach § 34a GewO".slice(0, TITEL_MAX),
    text: `Ada Wachmann · ab ${datum.slice(8, 10)}.${datum.slice(5, 7)}.${datum.slice(0, 4)} — Nachweis fehlt: Die Person wurde ohne Schichtfolge angelegt. Nach dem Erfassen des Nachweises gilt die Schichtfolge.`.slice(0, TEXT_MAX),
    ziel: "pruef",
    zeit: "30.12.2026, 07:45:00",
    erstellt: "2026-12-30T06:45:00.000Z",
    gelesen: false,
    dringend: true,
    quelle: { art: "schutzkonflikt", von: "l1" },
    ...override,
  });

  it("erlaubt exakt geformte s34a-Mitteilung vorn angehängt für neue s34aRuht-Person an aktive Leitung/Planung", () => {
    const altM = baseAlt();
    const neuM = { ...altM, personen: [...altM.personen, neuePerson()], nachrichten: [s34aMsg("l1"), s34aMsg("pl1"), ALT_MSG] };
    expect(nurGeplant(altM, neuM, basePlan, [neuePersonId], { von: "l1", heute })).toBeNull();
  });

  it("weist Löschung, Änderung, Umordnung und alle manipulierten/fremden Nachrichten fail-closed ab", () => {
    const altM = baseAlt();
    const neuBase = { ...altM, personen: [...altM.personen, neuePerson()] };
    const faelle = [
      ["gelöscht", []],
      ["alt geändert", [s34aMsg("l1"), { ...ALT_MSG, gelesen: false }]],
      ["hinten angehängt statt vorn", [ALT_MSG, s34aMsg("l1")]],
      ["fremde Nachricht", [{ id: "n-evil-1", personId: "l1", art: "hinweis", titel: "X", text: "Y" }, ALT_MSG]],
      ["falsche art", [s34aMsg("l1", heute, neuePersonId, { art: "hinweis" }), ALT_MSG]],
      ["falscher titel", [s34aMsg("l1", heute, neuePersonId, { titel: "Anderer Titel" }), ALT_MSG]],
      ["falscher text", [s34aMsg("l1", heute, neuePersonId, { text: "Manipuliert" }), ALT_MSG]],
      ["falsches ziel", [s34aMsg("l1", heute, neuePersonId, { ziel: "personal" }), ALT_MSG]],
      ["gelesen true", [s34aMsg("l1", heute, neuePersonId, { gelesen: true }), ALT_MSG]],
      ["dringend false", [s34aMsg("l1", heute, neuePersonId, { dringend: false }), ALT_MSG]],
      ["zusatzfeld", [s34aMsg("l1", heute, neuePersonId, { extra: 1 }), ALT_MSG]],
      ["falsche quelle.art", [s34aMsg("l1", heute, neuePersonId, { quelle: { art: "manuell", von: "l1" } }), ALT_MSG]],
      ["falsche quelle.von", [s34aMsg("l1", heute, neuePersonId, { quelle: { art: "schutzkonflikt", von: "evil" } }), ALT_MSG]],
      ["Empfänger Mitarbeiter", [s34aMsg("ma1"), ALT_MSG]],
      ["Empfänger ausgetretene Leitung", [s34aMsg("l-alt"), ALT_MSG]],
      ["Empfänger anonyme Leitung", [s34aMsg("l-anon"), ALT_MSG]],
      ["Person nicht in neueIds", [s34aMsg("l1", heute, "ma1"), ALT_MSG]],
      ["ungültiges Datum", [s34aMsg("l1", "2026-02-30"), ALT_MSG]],
      ["ungültiges erstellt", [s34aMsg("l1", heute, neuePersonId, { erstellt: "2026-02-30T00:00:00.000Z" }), ALT_MSG]],
      ["doppelte ID", [s34aMsg("l1"), s34aMsg("l1"), ALT_MSG]],
      ["falsche ID", [s34aMsg("l1", heute, neuePersonId, { id: "n-s34a-falsch" }), ALT_MSG]],
    ];
    for (const [label, nachrichten] of faelle) {
      expect(nurGeplant(altM, { ...neuBase, nachrichten }, basePlan, [neuePersonId], { von: "l1", heute }), label)
        .toBe("Feld nachrichten");
    }
    // Person ohne s34aRuht/imSchichtdienst:false darf ebenfalls keine s34a-Nachricht erzeugen
    const nichtRuhend = { ...altM, personen: [...altM.personen, neuePerson({ s34aRuht: false, imSchichtdienst: true })] };
    expect(nurGeplant(altM, { ...nichtRuhend, nachrichten: [s34aMsg("l1"), ALT_MSG] }, basePlan, [neuePersonId], { von: "l1", heute }))
      .toBe("Feld nachrichten");
    // Inaktiver §-34a-Schalter darf ebenfalls keine s34a-Nachricht erzeugen
    const s34aAusAlt = { ...altM, einstellungen: { s34a: { aktiv: false } } };
    const s34aAusNeu = { ...neuBase, einstellungen: { s34a: { aktiv: false } }, nachrichten: [s34aMsg("l1"), ALT_MSG] };
    expect(nurGeplant(s34aAusAlt, s34aAusNeu, basePlan, [neuePersonId], { von: "l1", heute }))
      .toBe("Feld nachrichten");
    // Abweichendes Konfliktdatum für dieselbe neue Person
    expect(nurGeplant(altM, { ...neuBase, nachrichten: [s34aMsg("l1", "2026-12-30"), s34aMsg("pl1", "2026-12-31"), ALT_MSG] }, basePlan, [neuePersonId], { von: "l1", heute }))
      .toBe("Feld nachrichten");
  });
});
