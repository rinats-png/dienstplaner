/* ==========================================================================
   A2 — Oberfläche „Schichtmodelle aus Datei“ gegen den ECHTEN Handler

   src/lib/import-schnittstelle.js + src/lib/import-schicht-ablauf.js + src/ansichten/import-schicht.jsx
   (gerendert mit renderToStaticMarkup) → server/funktionen/import.mjs → Bestand im Wegwerf-Datenverzeichnis.
   Kein Testdouble: fetchFn ist nur eine Brücke, die den Aufruf unverändert als Request an den Handler gibt.

   Geprüft: Ablauf wahl → zeitraum → vorschau → fertig; Wahl nur aus `erlaubt`; jede Wahl und jeder neue Zeitraum macht
   das Häkchen bzw. die Vorschau ungültig; ohne Häkchen keine Übernahme (kein Aufruf); Doppelklick startet keinen zweiten
   Schritt; Anzeige ohne Modellnamen, Personalnummern und Namen; Fehler als role=alert.
   Nicht geprüft (Pin-Antrag): der Einhängepunkt in src/ansichten/import.jsx (gepinnt) — die Komponente ist in der App
   noch nicht erreichbar.

   Aufruf: TZ=UTC npx vitest run pruefungen/import-schicht-oberflaeche.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mappe } from "./import-parser-hilfen.mjs";
import { erzeugeImportSchnittstelle, IMPORT_PFADE } from "../src/lib/import-schnittstelle.js";
import { erzeugeSchichtAblauf, befundeText, konfliktText, zeitraumFehler } from "../src/lib/import-schicht-ablauf.js";
import { ImportSchichtAnsicht } from "../src/ansichten/import-schicht.jsx";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, imp, B, V, sitzungAnlegen, heute, plus;
let raumNr = 0, nr = 0;

const dienstart = (id, kurz, start, ende) => ({ id, kurz, name: `Dienst ${kurz}`, start, ende, pause: 30 });
const person = (id, rolle, einheit, mehr = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...mehr });
async function neuerRaum() {
  const raum = `a2ui-${++raumNr}`;
  const m1 = { id: "m1", name: "Haus m1", status: "aktiv", einheiten: [{ id: "m1-e1", name: "Wohnbereich 1", versatz: 0 }], standorte: [],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    dienstarten: [dienstart("F", "F", "06:00", "14:00"), dienstart("N", "N", "22:00", "06:00")], qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    personen: [person("l1", "leitung", "ALLE"), person("x1", "mitarbeiter", "m1-e1", { vorname: "Testperson", nachname: "Ui", personalnummer: "4711" })],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] };
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1] }, { durch: "Prüfung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "Test LT", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
/** Brücke: UI-fetch → echter Handler; merkt Pfad und Rumpfschlüssel. */
function bruecke(token) {
  const aufrufe = [];
  const fetchFn = async (pfad, init = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.63.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      authorization: `Bearer ${token}`, ...(init.headers || {}) };
    aufrufe.push({ pfad, rumpf: typeof init.body === "string" ? JSON.parse(init.body) : null });
    return imp(new Request(`http://${WIRT}${pfad}`, { method: init.method, headers: kopf, body: init.body }), {});
  };
  return { fetchFn, aufrufe };
}
const montag = (d) => { let x = d; while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = plus(x, 1); return x; };
const MODELLE = [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => ["Woche-Geheim", d, "F"]), ["Woche-Geheim", 6, "-"], ["Woche-Geheim", 7, "-"],
  ...[1, 2, 3, 4, 5, 6].map((d) => ["Nacht-Geheim", d, "N"]), ["Nacht-Geheim", 7, "-"]];
const datei = (beginn) => mappe({ Modelle: MODELLE, Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["4711", "Woche-Geheim", beginn, 0]] });
const html = (a) => renderToStaticMarkup(h(ImportSchichtAnsicht, { z: a.zustand(), a, onClose() {} }));
const GEHEIM = ["Woche-Geheim", "Nacht-Geheim", "4711", "Testperson"];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-a2ui-"));
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  heute = (await import("../server/lib/zeiterfassung.mjs")).heuteBerlin();
  plus = (await import("../server/lib/schichtzuordnung.mjs")).plusTage;
});
afterAll(async () => { delete process.env.CENTRIC_IMPORT_AKTIV; if (wurzel) await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
afterEach(() => { V._zuruecksetzen(); });

describe("A2 Oberfläche gegen den echten Handler", { timeout: 120000 }, () => {
  it("Ablauf: Upload → Zeitraum → geprüfte Vorschau → Wahl → Häkchen → Übernahme; Anzeige ohne Namen", async () => {
    const { raum, token } = await neuerRaum();
    const { fetchFn, aufrufe } = bruecke(token);
    const beginn = montag(plus(`${Number(heute.slice(0, 4)) + 1}-06-01`, 0));
    const a = erzeugeSchichtAblauf(erzeugeImportSchnittstelle({ fetchFn }), { heute: () => plus(beginn, -1) });
    expect(a.zustand()).toMatchObject({ schritt: "wahl", von: beginn, bis: plus(beginn, 27) });
    expect(html(a)).toContain("Datei mit Schichtmodellen");
    expect(html(a)).toContain("Bitte entfernen Sie vor dem Import Gesundheitsangaben, Abwesenheitsgründe und alle für die Schichtzuordnung entbehrlichen Spalten.");
    await a.hochladen(datei(beginn));
    expect(a.zustand().schritt, a.zustand().fehler).toBe("zeitraum");
    expect(aufrufe[0].pfad).toBe(`${IMPORT_PFADE.upload}?art=schichtzyklus`);
    let s = html(a);
    expect(s).toContain("Modell #1: 7 Tage, 5 Dienste");
    expect(s).toContain("Prüfen und Vorschau erstellen");
    for (const g of GEHEIM) expect(s, g).not.toContain(g);

    await a.pruefen();
    expect(a.zustand().schritt, a.zustand().fehler).toBe("vorschau");
    expect(aufrufe.at(-1)).toMatchObject({ pfad: IMPORT_PFADE.vorschau, rumpf: { von: beginn, bis: plus(beginn, 27), modelle: {}, entscheidungen: {} } });
    s = html(a);
    expect(s).toContain("Modell #2");
    expect(s).toContain("Nachtdienste in Folge");
    expect(s).toContain('aria-label="Wahl für Modell 2"');
    expect(s).toContain('aria-label="Wahl für Zeile 1"');
    for (const g of GEHEIM) expect(s, g).not.toContain(g);
    expect(a.zustand().vorschau.zaehler).toMatchObject({ modelleNeu: 1, zuordnungenNeu: 1 });

    /* Ohne Häkchen: keine Übernahme, kein Aufruf. */
    const n = aufrufe.length;
    await a.uebernehmen();
    expect(aufrufe.length).toBe(n);
    /* Unzulässige Wahl (Modell 1 hat keinen Befund, aber „xyz“ gibt es nicht): kein Aufruf. */
    await a.modellWaehlen(1, "xyz");
    expect(aufrufe.length).toBe(n);
    /* Häkchen, dann Wahl: Häkchen fällt weg (neue Vorschau). */
    a.bestaetigtSetzen(true);
    expect(a.zustand().bestaetigt).toBe(true);
    await a.modellWaehlen(2, "uebernehmen");
    expect(aufrufe.at(-1).rumpf.modelle).toEqual({ 2: "uebernehmen" });
    expect(a.zustand()).toMatchObject({ schritt: "vorschau", bestaetigt: false });
    expect(a.zustand().vorschau.zaehler.modelleNeu).toBe(2);
    /* Doppelklick: zwei gleichzeitige Übernahmen → ein Aufruf. */
    a.bestaetigtSetzen(true);
    const vorUe = aufrufe.length;
    await Promise.all([a.uebernehmen(), a.uebernehmen()]);
    expect(aufrufe.length - vorUe).toBe(1);
    expect(a.zustand().schritt, a.zustand().fehler).toBe("fertig");
    s = html(a);
    expect(s).toContain("role=\"status\"");
    expect(s).toContain("2 Schichtmodelle neu, 1 Zuordnungen für 1 Personen");
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(m.schichtmodelle.map((x) => x.name)).toEqual(["Woche-Geheim", "Nacht-Geheim"]);
    expect(m.personen.find((p) => p.id === "x1").schichtmodellZuordnungen).toHaveLength(2);
  });

  it("Zeitraum: ungültig → Meldung, kein Aufruf; geänderter Zeitraum verwirft die Vorschau; Serverfehler als role=alert", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = JSON.stringify((await B.bestandLesen(laden(), raum)).bestand);
    const { fetchFn, aufrufe } = bruecke(token);
    const beginn = montag(plus(`${Number(heute.slice(0, 4)) + 1}-06-01`, 0));
    const a = erzeugeSchichtAblauf(erzeugeImportSchnittstelle({ fetchFn }), { heute: () => plus(beginn, -1) });
    await a.hochladen(datei(beginn));
    a.zeitraumSetzen(plus(beginn, 5), beginn);
    const n = aufrufe.length;
    await a.pruefen();
    expect(aufrufe.length).toBe(n);
    expect(a.zustand().fehler).toMatch(/nach dem Ende/);
    expect(html(a)).toContain('role="alert"');
    a.zeitraumSetzen(beginn, plus(beginn, 27));
    await a.pruefen();
    expect(a.zustand().schritt).toBe("vorschau");
    a.bestaetigtSetzen(true);
    a.zeitraumSetzen(beginn, plus(beginn, 20));
    expect(a.zustand()).toMatchObject({ schritt: "zeitraum", vorschau: null, bestaetigt: false });
    /* Prüfumfang zu groß: Text des Servers als Meldung, nichts geschrieben. */
    a.zeitraumSetzen(beginn, plus(beginn, 30000));
    await a.pruefen();
    expect(a.zustand().fehler).toMatch(/zu umfangreich/);
    expect(a.zustand().schritt).toBe("zeitraum");
    expect(JSON.stringify((await B.bestandLesen(laden(), raum)).bestand)).toBe(vorher);
    /* Abbrechen verwirft den Vorgang am Server. */
    const vorgang = a.zustand().vorgang;
    a.verwerfen();
    /* Das Verwerfen läuft ohne Warten (wie beim Schließen des Blatts); unter Last braucht der Aufruf länger (CI #690). */
    await expect.poll(() => V._roh(vorgang), { timeout: 10000 }).toBeNull();
    expect(a.zustand().schritt).toBe("wahl");
  });

  it("Texte: Befunde und Konflikte deutsch, Unbekanntes bleibt als Code; Zeitraumprüfung", () => {
    expect(befundeText([{ art: "nachtfolge" }, { art: "nachtfolge" }, { art: "ruhezeit" }], 5)).toBe("Nachtdienste in Folge (2), Ruhezeit (1) und 2 weitere");
    expect(befundeText([], 0)).toBe("keine");
    expect(konfliktText({ art: "rueckwirkend" })).toMatch(/Vergangenheit/);
    expect(konfliktText({ art: "neu-unbekannt" })).toBe("neu-unbekannt");
    expect(zeitraumFehler("2027-02-30", "2027-03-01")).toMatch(/Datum/);
    expect(zeitraumFehler("2027-03-01", "2027-03-01")).toBeNull();
  });
});
