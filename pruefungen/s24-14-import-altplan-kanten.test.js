/* ==========================================================================
   S24-14 — Import, Altplan & CSV-Sicherheit (Verhaltenstests)

   Prüft:
     1. src/csvfeld.js: CSV-Injection (=, +, -, @, auch nach Leerraum, Tab, CR,
        LF, NBSP, BOM), Quotierung (";,\t\r\n), Zahlen über csvFeld, BOM+CRLF
        über csvDatei.
     2. server/funktionen/import.mjs: BOM/CRLF, zitierte Felder, Formelzellen
        als reiner Text, wiederholte Kopfzeile, Duplikate (in Datei, im Betrieb,
        NFC/NFD/NBSP, über Mandantengrenze), Rollback bei Teilfehler (Wurf in
        anwenden & Schreibfehler in Ablage), Wiederholschutz, Cross-Tenant &
        Rollen/Body-Tampering.
     3. server/funktionen/altplan.mjs: BOM/CRLF, Formelzellen (nie ausgewertet,
        nie zurückgegeben), Duplikate, Cross-Tenant & Body-Tampering, sowie
        kanonische Schreibweise von `abweichungen` (`personId|JJJJ-MM-TT` ->
        `dienstartId | "-"`), ohne den Bestand zu verändern.

   Ausschließlich synthetische Testdaten.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { csvFeld, csvText, csvDatei } from "../src/csvfeld.js";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, imp, altplanHandler, B, V, U, sitzungAnlegen, schutz, altplanGrenze;
let raumNr = 0;
let reqNr = 0;

const kopf = (token, extra = {}) => {
  reqNr += 1;
  return {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.44.${Math.floor(reqNr / 250) % 250}.${reqNr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

async function hochladen(token, datei, { art, name = "s24-14.csv", typ = "application/octet-stream" } = {}) {
  const res = await imp(new Request(`http://${WIRT}/api/import/upload${art ? `?art=${art}` : ""}`, {
    method: "POST",
    headers: kopf(token, { "content-type": typ, "x-dateiname": encodeURIComponent(name) }),
    body: datei,
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, ...d };
}

async function impSchritt(token, weg, rumpf) {
  const res = await imp(new Request(`http://${WIRT}/api/import/${weg}`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/json" }),
    body: JSON.stringify(rumpf),
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, ...d };
}

async function altplanPost(token, rumpf) {
  const res = await altplanHandler(new Request(`http://${WIRT}/api/altplan-vorschau`, {
    method: "POST",
    headers: kopf(token, { "content-type": "application/json" }),
    body: JSON.stringify(rumpf),
  }), {});
  const text = await res.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { http: res.status, text, ...d };
}

const KOPF = ["Personalnummer", "Nachname", "Vorname", "E-Mail", "Funktion", "Einheit", "Eintritt", "Wochenstunden"];
const csvBomCrlf = (zeilen) => Buffer.from("\uFEFF" + zeilen.map((z) => z.join(";")).join("\r\n"), "utf8");

const person = (id, rolle, einheit, mehr = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: einheit,
  status: "aktiv",
  email: "",
  funktion: "Fachkraft",
  eintritt: "2020-01-01",
  wochenstunden: 38.5,
  urlaubsanspruch: 30,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  ...mehr,
});

const betrieb = (id, personen, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  status: "aktiv",
  einheiten: [{ id: `${id}-e1`, name: "Team Nord", versatz: 0 }],
  standorte: [],
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
    { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
  ],
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen,
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  ...extra,
});

async function neuerRaum() {
  const raum = `s24-14-${++raumNr}`;
  const m1 = betrieb("m1", [
    person("l1", "leitung", "ALLE"),
    person("p1", "planer", "ALLE"),
    person("x1", "mitarbeiter", "m1-e1", {
      vorname: "Klara",
      nachname: "Müller",
      personalnummer: "P-1001",
      email: "alt@example.invalid",
    }),
  ]);
  const m2 = betrieb("m2", [
    person("l2", "leitung", "ALLE"),
    person("y1", "mitarbeiter", "m2-e1", {
      vorname: "Fremd",
      nachname: "Person",
      personalnummer: "2002",
    }),
  ]);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1, m2] }, { durch: "Prüfung" });
  const t = {};
  const anlegen = async (k, rolle, pid, idx, mid) => {
    t[k] = (await sitzungAnlegen({ bestand: raum, name: `Test ${k}`, rolle, person: pid, betrieb: idx, mandantId: mid }, 2 * 3600 * 1000)).token;
  };
  await anlegen("LT1", "leitung", "l1", 0, "m1");
  await anlegen("PL1", "planer", "p1", 0, "m1");
  await anlegen("LT2", "leitung", "l2", 1, "m2");
  return { raum, t };
}

const lesen = async (raum) => B.bestandLesen(laden(), raum);
const mandantVon = async (raum, id) => (await lesen(raum)).bestand.mandanten.find((m) => m.id === id);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-14-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  altplanGrenze = { ...schutz.GRENZEN.altplanvorschau };
  schutz.GRENZEN.altplanvorschau = { ...altplanGrenze, versuche: 100000 };
  imp = (await import("../server/funktionen/import.mjs")).default;
  altplanHandler = (await import("../server/funktionen/altplan.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  U = await import("../server/lib/import/uebernahme.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});

afterAll(async () => {
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

afterEach(() => {
  U._pruefhaken.nachDatensatz = null;
  U._pruefhaken.ablage = null;
  if (V._pruefhaken) V._pruefhaken.vorParser = null;
  V._zuruecksetzen();
  schutz.GRENZEN.altplanvorschau = { ...altplanGrenze, versuche: 100000 };
});

describe("S24-14 — CSV-Sicherheit (src/csvfeld.js)", () => {
  it("neutralisiert Formel-Injection (=, +, -, @) auch nach Whitespace, Tab, CR, LF, NBSP und BOM", () => {
    const payloads = [
      "=1+1",
      "+2+3",
      "-4+5",
      "@SUM(A1:A2)",
      "   =CMD|' /C calc'!A0",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      "\u00A0+cmd",
      "\uFEFF-1+2",
      "\tTabStart",
      "\rCrStart",
    ];
    for (const p of payloads) {
      const out = csvText(p);
      expect(out.startsWith("'") || out.startsWith("\"'"), `Unneutralisiert: ${JSON.stringify(p)} -> ${JSON.stringify(out)}`).toBe(true);
    }
  });

  it("maskiert Trennzeichen, Anführungszeichen und Zeilenumbrüche inkl. Formel-Kombinationen", () => {
    expect(csvText('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
    expect(csvText("=1;2")).toBe('"\'=1;2"');
    expect(csvText("=1,2")).toBe('"\'=1,2"');
    expect(csvText("+a\tb")).toBe('"\'+a\tb"');
    expect(csvText("@a\r\nb")).toBe('"\'@a\r\nb"');
    expect(csvText("Müller, Anna")).toBe('"Müller, Anna"');
    expect(csvText("Team; Süd")).toBe('"Team; Süd"');
    expect(csvText("normal")).toBe("normal");
    expect(csvText(null)).toBe("");
    expect(csvText(undefined)).toBe("");
    expect(csvText(0)).toBe("0");
  });

  it("csvFeld erhält Zahlen wie -2,50 unverändert und quotiert ;, \", CR, LF; csvDatei schreibt BOM und CRLF", () => {
    expect(csvFeld("-2,50")).toBe("-2,50");
    expect(csvFeld('a;"b"\r\nc')).toBe('"a;""b""\r\nc"');
    expect(csvFeld(null)).toBe("");
    const datei = csvDatei(["Kopf;Wert", "Süd;1,5"]);
    expect(datei.startsWith("\uFEFF")).toBe(true);
    expect(datei).toBe("\uFEFFKopf;Wert\r\nSüd;1,5");
    expect(datei.includes("\r\n")).toBe(true);
    expect(datei.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: prüft reines CRLF ohne einzelne LF-Zeilenumbrüche
  });
});

describe("S24-14 — Import-Endpunkt (/api/import/*)", { timeout: 120000 }, () => {
  it("verarbeitet BOM + CRLF, zitierte Felder und Formelzellen als reinen Text (Re-Export via csvText sicher)", async () => {
    const { raum, t } = await neuerRaum();
    const datei = csvBomCrlf([
      KOPF,
      ["3001", '"=CMD|calc"', '"Anna; ""A"""', "a@example.invalid", "+1+1", "Team Nord", "01.03.2026", "32"],
      ["3002", "-2+3", "Ben", "b@example.invalid", "@SUM(1,2)", "Team Nord", "2026-03-02", "40"],
      KOPF, // wiederholte Kopfzeile -> Fehler, kein Datensatz angelegt
    ]);
    const up = await hochladen(t.LT1, datei);
    expect(up.status).toBe(201);
    expect(up.format).toBe("csv");

    const an = await impSchritt(t.LT1, "analyse", { vorgang: up.vorgang });
    expect(an.status).toBe(200);
    expect(an.datensaetze[0].werte.nachname).toBe("=CMD|calc");
    expect(an.datensaetze[0].werte.vorname).toBe('Anna; "A"');
    expect(an.datensaetze[0].werte.funktion).toBe("+1+1");
    expect(an.datensaetze[1].werte.nachname).toBe("-2+3");
    expect(an.datensaetze[1].werte.funktion).toBe("@SUM(1,2)");
    expect(an.datensaetze[2].fehler).toContain("Wiederholte Kopfzeile");
    expect(an.datensaetze[2].erlaubt).toEqual(["ueberspringen"]);

    // Ausgabeschutz gegen CSV-Injection beim Re-Export
    expect(csvText(an.datensaetze[0].werte.nachname).startsWith("'")).toBe(true);
    expect(csvText(an.datensaetze[0].werte.funktion).startsWith("'")).toBe(true);
    expect(csvText(an.datensaetze[1].werte.nachname).startsWith("'")).toBe(true);
    expect(csvText(an.datensaetze[1].werte.funktion).startsWith('"\'')).toBe(true);

    const vs = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang });
    expect(vs.status).toBe(200);
    expect(vs.zaehler.neu).toBe(2);
    expect(vs.zaehler.uebersprungen).toBe(1);

    const ue = await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(ue.status).toBe(200);
    expect(ue.zaehler.neu).toBe(2);

    const m1 = await mandantVon(raum, "m1");
    expect(m1.personen.find((p) => p.personalnummer === "3001")?.nachname).toBe("=CMD|calc");
    expect(m1.personen.find((p) => p.personalnummer === "3002")?.funktion).toBe("@SUM(1,2)");

    // Wiederholschutz: gleiche Datei für denselben Betrieb -> 409
    const up2 = await hochladen(t.LT1, datei);
    const an2 = await impSchritt(t.LT1, "analyse", { vorgang: up2.vorgang });
    const vs2 = await impSchritt(t.LT1, "vorschau", { vorgang: up2.vorgang });
    expect(an2.status).toBe(200);
    expect(vs2.status).toBe(200);
    const ue2 = await impSchritt(t.LT1, "uebernahme", { vorgang: up2.vorgang, bestaetigung: vs2.bestaetigung });
    expect(ue2.status).toBe(409);
    expect(ue2.code).toBe("DATEI_BEREITS_UEBERNOMMEN");
  });

  it("erkennt Duplikate (Datei-Varianten, Bestand NFC/NFD/NBSP) und trennt Mandanten strikt", async () => {
    const { raum, t } = await neuerRaum();
    const datei = csvBomCrlf([
      KOPF,
      ["P-5001", "Sommer", "Sina", "", "Fachkraft", "Team Nord", "", "30"],
      ["p05001", "Winter", "Willi", "", "Fachkraft", "Team Nord", "", "30"], // äquivalente Nummer in Datei
      ["", "Mu\u0308ller", "Klara\u00A0", "", "Fachkraft", "Team Nord", "", "30"], // NFD+NBSP-Namensdublette zu x1
      ["2002", "Neu", "AusM2", "", "Fachkraft", "Team Nord", "", "30"], // existiert nur in m2!
    ]);
    const up = await hochladen(t.LT1, datei);
    const an = await impSchritt(t.LT1, "analyse", { vorgang: up.vorgang });
    expect(an.status).toBe(200);

    // Beide Datei-Dubletten blockiert
    expect(an.datensaetze[0].dublette?.art).toBe("personalnummer-datei");
    expect(an.datensaetze[1].dublette?.art).toBe("personalnummer-datei");
    expect(an.datensaetze[0].erlaubt).toEqual(["ueberspringen", "klaeren"]);
    expect(an.datensaetze[1].erlaubt).toEqual(["ueberspringen", "klaeren"]);

    // Name (NFD + NBSP) nur als Klärungsvorschlag, nie auto-update
    expect(an.datensaetze[2].dublette).toEqual({ art: "name", personId: "x1" });
    expect(an.datensaetze[2].vorgabe).toBe("klaeren");
    expect(an.datensaetze[2].erlaubt).not.toContain("aktualisieren");

    // Nummer aus fremdem Mandant m2 ist in m1 keine Dublette
    expect(an.datensaetze[3].dublette).toBeNull();
    expect(an.datensaetze[3].vorgabe).toBe("neu");

    // Erzwingen einer Datei-Dublette -> 422
    const erzwingen = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, entscheidungen: { 1: "neu" } });
    expect(erzwingen.status).toBe(422);
    expect(erzwingen.code).toBe("ENTSCHEIDUNG_UNZULAESSIG");

    // Cross-Tenant: LT2 sieht Vorgang von LT1 nicht (404)
    for (const weg of ["analyse", "vorschau", "uebernahme", "verwerfen"]) {
      const fremd = await impSchritt(t.LT2, weg, { vorgang: up.vorgang, bestaetigung: "x" });
      expect(fremd.status, weg).toBe(404);
      expect(fremd.code, weg).toBe("NICHT_GEFUNDEN");
    }

    // Body-Tampering wird ignoriert (m2 bleibt unberührt, Planer darf nicht org.edit)
    const upPl = await hochladen(t.PL1, csvBomCrlf([KOPF, ["7777", "Test", "Org", "", "Fachkraft", "Neue Einheit", "", "30"]]));
    await impSchritt(t.PL1, "analyse", { vorgang: upPl.vorgang, mandantId: "m2", raum: "fremd" });
    const vsPl = await impSchritt(t.PL1, "vorschau", { vorgang: upPl.vorgang, einheitenAnlegen: true, orgEdit: true, mandantId: "m2" });
    expect(vsPl.status).toBe(403);
    expect(vsPl.code).toBe("ORG_EDIT_FEHLT");

    expect((await mandantVon(raum, "m2")).personen.map((p) => p.id)).toEqual(["l2", "y1"]);
  });

  it("Rollback bei Teilfehlern: Wurf mitten in anwenden und Schreibfehler lassen Bestand und Wiederholschutz unberührt", async () => {
    const { raum, t } = await neuerRaum();
    const datei = csvBomCrlf([
      KOPF,
      ["4001", "Erste", "Person", "", "Fachkraft", "Team Nord", "01.04.2026", "30"],
      ["4002", "Zweite", "Person", "", "Fachkraft", "Team Nord", "01.04.2026", "30"],
    ]);
    const vorher = await lesen(raum);
    const up = await hochladen(t.LT1, datei);
    await impSchritt(t.LT1, "analyse", { vorgang: up.vorgang });
    const vs = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang });
    expect(vs.status).toBe(200);

    // 1) Abbruch nach dem 1. von 2 Datensätzen
    U._pruefhaken.nachDatensatz = (i) => { if (i === 1) throw new Error("Boom nach 1"); };
    const fail1 = await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(fail1.status).toBe(500);
    expect(fail1.code).toBe("UEBERNAHME_ABGEBROCHEN");
    expect((await lesen(raum)).stand).toBe(vorher.stand);
    expect((await mandantVon(raum, "m1")).personen.some((p) => ["4001", "4002"].includes(p.personalnummer))).toBe(false);

    // 2) Schreibfehler in Ablage -> 503, nichts geschrieben
    U._pruefhaken.nachDatensatz = null;
    U._pruefhaken.ablage = (orig) => new Proxy(orig, {
      get(target, prop) {
        if (prop === "set" || prop === "setJSON") return async () => { throw new Error("Platte voll"); };
        const val = target[prop];
        return typeof val === "function" ? val.bind(target) : val;
      },
    });
    const fail2 = await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(fail2.status).toBe(503);
    expect(fail2.code).toBe("SCHREIBEN_FEHLGESCHLAGEN");
    expect((await lesen(raum)).stand).toBe(vorher.stand);
    expect((await mandantVon(raum, "m1")).personen.some((p) => ["4001", "4002"].includes(p.personalnummer))).toBe(false);

    // 3) Wiederholung ohne Fehler gelingt vollständig (kein verbrannter Wiederholschutz)
    U._pruefhaken.ablage = null;
    const ok = await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung });
    expect(ok.status).toBe(200);
    expect(ok.zaehler.neu).toBe(2);
    const nach = await mandantVon(raum, "m1");
    expect(nach.personen.filter((p) => ["4001", "4002"].includes(p.personalnummer))).toHaveLength(2);
  });

  it("erfordert Bestätigung für Aktualisierung und lehnt veralteten Bestätigungscode ab", async () => {
    const { raum, t } = await neuerRaum();
    const datei = csvBomCrlf([
      KOPF,
      ["P-1001", "Müller", "Klara", "neu@example.invalid", "Fachkraft", "Team Nord", "", "30"],
    ]);
    const up = await hochladen(t.LT1, datei);
    await impSchritt(t.LT1, "analyse", { vorgang: up.vorgang });

    const ohneBest = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, entscheidungen: { 1: "aktualisieren" } });
    expect(ohneBest.status).toBe(422);
    expect(ohneBest.code).toBe("AKTUALISIERUNG_OHNE_BESTAETIGUNG");

    const vs1 = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, entscheidungen: { 1: "aktualisieren" }, bestaetigungen: { 1: true } });
    expect(vs1.status).toBe(200);
    const vs2 = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, entscheidungen: { 1: "ueberspringen" } });
    expect(vs2.status).toBe(200);

    const alt = await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs1.bestaetigung });
    expect(alt.status).toBe(409);
    expect(alt.code).toBe("VORSCHAU_VERALTET");
    expect((await mandantVon(raum, "m1")).personen.find((p) => p.id === "x1")?.email).toBe("alt@example.invalid");
  });

  it("ALT-06: planRevision-Abgleich fail-closed (409), ungültige Aktion (400) und Mitarbeiter 403 im Personalimport", async () => {
    const { raum, t } = await neuerRaum();
    const maTok = (await sitzungAnlegen({ bestand: raum, name: "MA", rolle: "mitarbeiter", person: "x1", betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    const vorher = JSON.stringify((await lesen(raum)).bestand);
    const datei = csvBomCrlf([KOPF, ["4999", "Neu", "Mensch", "", "Fachkraft", "Team Nord", "01.05.2026", "30"]]);
    expect((await hochladen(maTok, datei)).status).toBe(403);

    const up = await hochladen(t.LT1, datei);
    expect(up.status).toBe(201);
    const an = await impSchritt(t.LT1, "analyse", { vorgang: up.vorgang, aktion: "analysieren" });
    expect(an.status).toBe(200);
    expect(typeof an.planRevision).toBe("string");
    expect((await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, planRevision: "falscher-stand" })).code).toBe("VORSCHAU_VERALTET");
    const vs = await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, planRevision: an.planRevision });
    expect(vs.status).toBe(200);
    expect((await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, planRevision: "falscher-stand" })).code).toBe("VORSCHAU_VERALTET");
    expect((await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, aktion: "entwurfUebernehmen" })).code).toBe("RUMPF_UNGUELTIG");
    expect((await impSchritt(t.LT1, "uebernahme", { vorgang: up.vorgang, bestaetigung: vs.bestaetigung, planRevision: "" })).code).toBe("RUMPF_UNGUELTIG");
    expect(JSON.stringify((await lesen(raum)).bestand)).toBe(vorher);
  });
});

describe("S24-14 — Altplan-Vorschau (/api/altplan-vorschau) & kanonische abweichungen", { timeout: 120000 }, () => {
  it("behandelt BOM, CRLF, NFC/NFD, Formelzellen, Duplikate und Mandantentrennung ohne Datenleck", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = JSON.stringify((await lesen(raum)).bestand);

    const res = await altplanPost(t.LT1, {
      tabelle: [
        ["\uFEFFPersonalnummer", "Datum", "Dienst"],
        ["P-1001", " 03.03.2099\r\n", "Fru\u0308h\r\n"], // NFD + CRLF -> matcht F
        ["P-1001", "04.03.2099", "F"], // doppelt (Zeile 3 & 4)
        ["P-1001", "04.03.2099", "N"],
        ["=1+1", "05.03.2099", "F"], // Formel als Person -> unbekannt, nie geleakt
        ["P-1001", "06.03.2099", "@SUM(A1:A2)"], // Formel als Kürzel -> unbekannt, nie geleakt
        ["2002", "07.03.2099", "F"], // Person nur in m2 -> unbekannt
      ],
    });
    expect(res.http).toBe(200);
    expect(res.status).toBe("ok");
    expect(res.vorschau.zahlen.zugeordnet).toBe(1);
    expect(res.vorschau.zahlen.doppelt).toBe(2);
    expect(res.vorschau.nichtZugeordnet.zeilenDoppelt).toEqual([2, 3]);
    expect(res.vorschau.zahlen.unbekanntePerson).toBe(2);
    expect(res.vorschau.zahlen.unbekanntKuerzel).toBe(1);
    expect(res.vorschau.unterschied.zeilen).toEqual([
      { zeile: 1, personId: "x1", datum: "2099-03-03", status: "neu", heute: null, vorschlag: "F" },
    ]);

    // Keine Zellinhalte / Formeln / fremde Personalnummern in der Antwort
    for (const leck of ["=1+1", "@SUM", "2002", "P-1001", "Fru\u0308h"]) {
      expect(res.text, leck).not.toContain(leck);
    }

    // Body-Tampering mit mandantId / abweichungen wird strikt abgewiesen (400)
    expect((await altplanPost(t.LT1, { tabelle: [["Personalnummer", "Datum", "Dienst"]], mandantId: "m2" })).http).toBe(400);
    expect((await altplanPost(t.LT1, { tabelle: [["Personalnummer", "Datum", "Dienst"]], abweichungen: { "x1|2099-03-03": "F" } })).http).toBe(400);

    // Bestand unverändert
    expect(JSON.stringify((await lesen(raum)).bestand)).toBe(vorher);
  });

  it("rechnet im Kern gegen kanonische abweichungen (personId|JJJJ-MM-TT -> dienstartId | '-') ohne Mutation", async () => {
    const abwOriginal = {
      "x1|2099-03-01": "F",
      "x1|2099-03-02": "F",
      "x1|2099-03-03": "F",
    };
    const m = betrieb("m1", [
      person("l1", "leitung", "ALLE"),
      person("x1", "mitarbeiter", "m1-e1", { personalnummer: "P-1001" }),
    ], { abweichungen: { ...abwOriginal } });

    const erg = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "l1", bestand: "r", mandantId: "m1" },
      anfrage: {
        zeilen: [
          { personalnummer: "P-1001", datum: "2099-03-01", kuerzel: "F" },    // gleich
          { personalnummer: "P-1001", datum: "2099-03-02", kuerzel: "N" },    // geaendert (und Ruhezeitkonflikt zu F am 03.03.)
          { personalnummer: "P-1001", datum: "2099-03-03", kuerzel: "F" },    // gleich, löst nach N am 02.03. Ruhezeitkonflikt aus
          { personalnummer: "P-1001", datum: "2099-03-04", kuerzel: "N" },    // neu
          { personalnummer: "P-1001", datum: "2099-03-05", kuerzel: "frei" }, // gleich (ohne Altplan auch frei)
        ],
      },
      heute: "2099-01-01",
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    });

    expect(erg.unterschied.zeilen.map((z) => [z.datum, z.status, z.heute, z.vorschlag])).toEqual([
      ["2099-03-01", "gleich", "F", "F"],
      ["2099-03-02", "geaendert", "F", "N"],
      ["2099-03-03", "gleich", "F", "F"],
      ["2099-03-04", "neu", null, "N"],
      ["2099-03-05", "gleich", null, null],
    ]);
    expect(erg.konflikteStatus).toBe("ok");
    expect(erg.konflikte.some((k) => k.art === "ruhezeit" && k.datum === "2099-03-03" && k.personId === "x1")).toBe(true);
    expect(m.abweichungen).toEqual(abwOriginal);

    // Kanonische Entfall-Prüfung: bestehendes "F" + Altplan "frei" -> "entfaellt"
    const m2 = betrieb("m1", [
      person("l1", "leitung", "ALLE"),
      person("x1", "mitarbeiter", "m1-e1", { personalnummer: "P-1001" }),
    ], { abweichungen: { "x1|2099-03-10": "F" } });
    const erg2 = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "l1", bestand: "r", mandantId: "m1" },
      anfrage: { zeilen: [{ personalnummer: "P-1001", datum: "2099-03-10", kuerzel: "-" }] },
      heute: "2099-01-01",
      ladeBestand: async () => ({ version: 9, mandanten: [m2] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    });
    expect(erg2.unterschied.zeilen).toEqual([
      { zeile: 1, personId: "x1", datum: "2099-03-10", status: "entfaellt", heute: "F", vorschlag: null },
    ]);
    expect(m2.abweichungen).toEqual({ "x1|2099-03-10": "F" });
  });
});

describe("Import- und Zuordnungsspeicher-Härtung (fail-closed)", () => {
  it("weist leere/whitespace planRevision mit 400 und fehlenden dateiHash / stand-null mit 409 ab", async () => {
    const { raum, t } = await neuerRaum();
    const datei = csvBomCrlf([KOPF, ["3101", "Test", "Alpha", "a@example.invalid", "Fachkraft", "Team Nord", "2026-03-01", "32"]]);
    const up = await hochladen(t.LT1, datei);
    expect(up.status).toBe(201);
    expect((await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, planRevision: "   " })).code).toBe("RUMPF_UNGUELTIG");
    expect((await impSchritt(t.LT1, "vorschau", { vorgang: up.vorgang, planRevision: "null" })).code).toBe("VORSCHAU_VERALTET");

    const { uebernehmen } = await import("../server/lib/import/uebernahme.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const rOhneHash = await uebernehmen({
      store,
      sitzung: { rolle: "leitung", person: "l1", bestand: raum, mandantId: "m1" },
      vorgang: { besitz: { raum, mandantId: "m1" } },
      bestaetigung: "h1",
      momentaufnahme: { dateiHash: "", zeilen: [], zuordnung: {}, entscheidungen: {}, bestaetigungen: {}, einheitenAnlegen: false },
      heute: "2026-03-01",
      orgEdit: true,
      protokolliere: async () => {},
    });
    expect(rOhneHash).toMatchObject({ ok: false, status: 409, code: "VORSCHAU_VERALTET" });
  });

  it("erkennt korrupte Mapping-Einträge (Scope-Fälschung, Status/Widerruf-Widerspruch, Hash/dienstId) fail-closed und widerruft idempotent", async () => {
    const {
      altplanMappingsSchluessel,
      altplanMappingsLaden,
      altplanMappingSpeichern,
      altplanMappingWiderrufen,
    } = await import("../server/lib/import/altplan-mappings-store.mjs");

    const mem = new Map();
    let setzt = 0;
    const store = {
      async get(k) { return mem.has(k) ? structuredClone(mem.get(k)) : null; },
      async setJSON(k, v) { setzt += 1; mem.set(k, structuredClone(v)); },
    };
    const basisOpt = { storeHolen: () => store, raum: "raum-m1", mandantId: "m1", standortId: "s1", vorlageId: "v1" };
    const hashA = "a".repeat(64);
    const gespeichert = await altplanMappingSpeichern({
      ...basisOpt,
      typ: "kuerzel",
      rohCode: "FR",
      ziel: { rolle: "dienst", dienstId: "F" },
      legendeHash: hashA,
      akteurId: "lt1",
      zeitpunkt: "2026-03-01T10:00:00Z",
    });
    expect(gespeichert.neuAngelegt).toBe(true);
    const id = gespeichert.eintrag.id;

    // Zweiter Widerruf bleibt idempotent (originaler Zeitstempel & Version bleiben erhalten, kein Schreibvorgang)
    const rev1 = await altplanMappingWiderrufen({ ...basisOpt, id, akteurId: "lt1", zeitpunkt: "2026-03-01T11:00:00Z" });
    const setztNachRev1 = setzt;
    const rev2 = await altplanMappingWiderrufen({ ...basisOpt, id, akteurId: "lt2", zeitpunkt: "2026-03-02T12:00:00Z" });
    expect(rev2).toMatchObject({ bereitsWiderrufen: true });
    expect(rev2.eintrag.version).toBe(rev1.eintrag.version);
    expect(rev2.eintrag.widerrufenAm).toBe("2026-03-01T11:00:00Z");
    expect(setzt).toBe(setztNachRev1);

    const key = altplanMappingsSchluessel("raum-m1", "m1");
    const gueltig = structuredClone(mem.get(key));

    // 1. Widersprüchlicher Status/Widerruf
    const bad1 = structuredClone(gueltig);
    bad1.eintraege[0].status = "aktiv";
    bad1.eintraege[0].widerrufen = true;
    mem.set(key, bad1);
    await expect(altplanMappingsLaden(basisOpt)).rejects.toMatchObject({ code: "SPEICHER_KORRUPT" });

    // 2. Manipulierter Scope
    const bad2 = structuredClone(gueltig);
    bad2.eintraege[0].scope = JSON.stringify(["m2", "s1", "v1"]);
    mem.set(key, bad2);
    await expect(altplanMappingsLaden(basisOpt)).rejects.toMatchObject({ code: "SPEICHER_KORRUPT" });

    // 3. Ungültiger legendeHash
    const bad3 = structuredClone(gueltig);
    bad3.eintraege[0].legendeHash = "nicht-hex";
    mem.set(key, bad3);
    await expect(altplanMappingsLaden(basisOpt)).rejects.toMatchObject({ code: "SPEICHER_KORRUPT" });

    // 4. Dienst ohne dienstId
    const bad4 = structuredClone(gueltig);
    bad4.eintraege[0].ziel = { rolle: "dienst", dienstId: "   " };
    mem.set(key, bad4);
    await expect(altplanMappingsLaden(basisOpt)).rejects.toMatchObject({ code: "SPEICHER_KORRUPT" });
  });
});
