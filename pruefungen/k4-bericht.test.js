/* ==========================================================================
   K4-P1: Schwärzungs-Wrapper werkzeug/k4-bericht.mjs — Tests. Nur synthetische Daten und Lockvogel-Namen.

   Prüft: (1) Positivliste je Quelle mit Sollausgabe, (2) Lockvogel-Namen, -Mailadressen, -Pfade, -Ziffernfolgen kommen
   nie in den Bericht (alle vier Quellen, feindliche Zeilen), (3) unbekannte Zeilen -> [ENTFERNT] mit Zählung der
   Stufenwörter, (4) Fehlertexte nur als Klasse, (5) Alias stabil, Zuordnung nur lokal mit Modus 600 (Ablehnung bei
   falschem Modus, Link, Repository), (6) zweite Schicht (Ausgabeprüfung) einzeln, (7) Grenzen und Randfälle,
   (8) Lauf mit den echten Werkzeugen (betriebskennungen-pruefen, deploy-abgleich), (9) Mutationen: ein eingeschleuster
   Klarname MUSS rot werden — je Schicht einzeln und beide zusammen.
   Aufruf: npx vitest run pruefungen/k4-bericht.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { dateiname } from "../server/lib/ablage.mjs";
import * as K from "../werkzeug/k4-bericht.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(WURZEL, "werkzeug", "k4-bericht.mjs");
const QUELLE = readFileSync(CLI, "utf8");
const POSIX = process.platform !== "win32";

let T;
const neu = (/** @type {string} */ n) => { const d = path.join(T, n); mkdirSync(d, { recursive: true }); return d; };
const cli = (/** @type {string[]} */ args, /** @type {string} */ input = "") =>
  spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", input, timeout: 60000 });

/** Lockvogel: Wenn eines davon im Bericht steht, ist geschwärzt worden, was nicht hätte durchkommen dürfen. */
const LOCKVOGEL = ["mueller", "schmidt", "firma-beispiel", "max.mustermann", "mustermann", "anna beispiel", "49170123456789", "/home", "kunde@", "@", "pfad-geheim", "etag_alt", "personal"];
/** Prüfung der Berichte durch den Test selbst (unabhängig von den Schichten des Wrappers). */
const leckFrei = (/** @type {string} */ bericht) => {
  const v = [];
  const klein = bericht.toLowerCase();
  for (const l of LOCKVOGEL) if (klein.includes(l)) v.push(`Lockvogel ${l}`);
  if (/\d{8,}/.test(bericht)) v.push("Ziffernfolge");
  if (/[A-Za-z0-9_-]+\.(de|com|invalid|json|log)\b/.test(bericht)) v.push("Dateiname oder Domäne");
  return v;
};

const probe = (/** @type {boolean} */ ok, /** @type {string} */ wer, /** @type {string} */ rest, d = "") =>
  `${ok ? "BESTANDEN      " : "FEHLGESCHLAGEN "} ${wer}: ${rest} ${d}`;
const SZENEN = /** @type {Array<[string, string]>} */ ([
  ["betriebskennungen", [
    "OK     t-mueller-praxis-dr-schmidt: 2 Betrieb(e), typeof id: string=2",
    "NO-GO  kunde@firma-beispiel.de: 1 Betrieb(e), typeof id: number=1",
    "FEHLER /home/max.mustermann/daten/raum: nicht lesbar (ENOENT: no such file '/home/max.mustermann/pfad-geheim.json')",
    "FEHLER Anna Beispiel GmbH: keine Betriebsliste",
    "WARNUNG Mustermann hat 49170123456789 angerufen",
    "OK     t-x: 49170123456789 Betrieb(e), typeof id: string=1",
    "Ablage: Dateien unter /home/max.mustermann/daten-mig-pfad-geheim",
    "BETRIEBSKENNUNGEN: 4 Raum/Räume gelesen, 2 Befund(e) — NO-GO für den Wechsel bis zur Entscheidung",
  ].join("\n")],
  ["migrationsprobe", [
    "Räume (kern:): 2 · Altform bestand:: 1",
    probe(true, "t-mueller-praxis-dr-schmidt [Betrieb 1/2]", "lesbar über die API (200), 2 Betrieb(e) [3P/0A/1E,1P/2A/0E]", "HTTP 200"),
    probe(false, "kunde@firma-beispiel.de", "lesbar über die API (200)", "Frist 30000 ms überschritten: /home/max.mustermann/pfad-geheim"),
    probe(true, "t-mueller-praxis-dr-schmidt", "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich (nur Schlüsselreihenfolge anders)", "PUT 200: geschrieben, Inhalt gleich"),
    probe(false, "Anna Beispiel GmbH", "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich", "PUT 409: nicht geschrieben (Kandidat lehnt ab) etag_alt Mustermann personal kunde@firma-beispiel.de"),
    probe(false, "Anna Beispiel GmbH", "unveränderter Schreibzyklus", "fetch failed ECONNREFUSED 127.0.0.1:3012"),
    probe(false, "raum-ohne-betrieb", "lesbar (mindestens ein Betrieb in der Ablage)", "kein Betrieb"),
    "MIGRATIONSPROBE: 3/6",
  ].join("\n")],
  ["abgleich", [
    "fehlend: centric/kern%3Amueller-praxis-dr-schmidt.json",
    "abweichend: centric/account%3Akunde%40firma-beispiel.de",
    "nach dem Start geändert: /data/centric/pfad-geheim",
    JSON.stringify({ gleich: 40, abweichend: 1, fehlend: 1, nachStart: 1, ausgelassen: 3, ok: false }),
  ].join("\n")],
  ["startprotokoll", [
    "Herkunft: X-Forwarded-For wird von 49170123456789 vertrauten Einträgen angenommen.",
    "Herkunft: X-Forwarded-For wird von 1 vertrauten Einträgen angenommen.",
    "Widerrufbuch: 4 Einträge, 2 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 3 Marken, 1 Regime-Marken angelegt",
    "WARNUNG Widerrufbuch: Raum t-mueller-praxis-dr-schmidt unlesbar in /home/max.mustermann/pfad-geheim. Das Buch ist prüfbar",
    "Funktionen: bestand /api/bestand, anna-beispiel /api/anna",
    "CENTRIC läuft auf Port 3000, Daten: /home/max.mustermann/data",
    "WARNUNG Max Mustermann hat sich angemeldet (kunde@firma-beispiel.de)",
    "Sicherungsschlüssel: Zustandsverzeichnis nutzbar (pfad-geheim)",
  ].join("\n")],
]);

beforeAll(() => { T = mkdtempSync(path.join(tmpdir(), "k4-bericht-test-")); });
afterAll(() => { if (T) rmSync(T, { recursive: true, force: true }); });

/* ============================================================================================================== */
describe("Positivliste: Sollausgabe je Quelle", () => {
  it("betriebskennungen", () => {
    const z = new K.Zuordnung();
    const r = K.berichtBauen("betriebskennungen", [
      "OK     t-eins: 2 Betrieb(e), typeof id: string=2",
      "NO-GO  t-zwei: 3 Betrieb(e), typeof id: number=1, string=2",
      "FEHLER t-drei: nicht lesbar (Unexpected token } in JSON)",
      "FEHLER t-vier: keine Betriebsliste",
      "ABBRUCH Isolation",
      "",
      "BETRIEBSKENNUNGEN: 2 Raum/Räume gelesen, 2 Befund(e) — NO-GO für den Wechsel bis zur Entscheidung",
    ].join("\n"), z, { exit: 1 });
    expect(r.zeilen).toEqual([
      "K4-BERICHT Fassung 1", "Quelle: betriebskennungen", "Exit: 1",
      "OK R01: 2 Betrieb(e), typeof id: string=2",
      "NO-GO R02: 3 Betrieb(e), typeof id: number=1, string=2",
      "FEHLER R03: nicht lesbar, Fehlerklasse FORMAT",
      "FEHLER R04: keine Betriebsliste",
      "ABBRUCH Isolation",
      "BETRIEBSKENNUNGEN: 2 Raum/Räume gelesen, 2 Befund(e), NO-GO für den Wechsel bis zur Entscheidung",
      "Zeilen: 6, davon ENTFERNT: 0, davon mit Stufenwort: 0", "Räume: 4",
    ]);
  });

  it("betriebskennungen: Erfolgs- und Leerzeile", () => {
    const z = new K.Zuordnung();
    const r = K.berichtBauen("betriebskennungen", "OK     t-a: 1 Betrieb(e), typeof id: -\n\nBETRIEBSKENNUNGEN: 1 Raum/Räume gelesen, alle Kennungen Zeichenketten\nBETRIEBSKENNUNGEN: 0 Raum/Räume gelesen, nichts belegt\n", z);
    expect(r.zeilen.slice(2, -2)).toEqual([
      "OK R01: 1 Betrieb(e), typeof id: -",
      "BETRIEBSKENNUNGEN: 1 Raum/Räume gelesen, alle Kennungen Zeichenketten",
      "BETRIEBSKENNUNGEN: 0 Raum/Räume gelesen, nichts belegt",
    ]);
  });

  it("migrationsprobe", () => {
    const z = new K.Zuordnung();
    const r = K.berichtBauen("migrationsprobe", [
      "Räume (kern:): 2 · Altform bestand:: 1",
      probe(true, "t-a [Betrieb 2/3]", "lesbar über die API (200), 3 Betrieb(e) [3P/0A/1E,1P/2A/0E,0P/0A/0E]", "HTTP 200"),
      probe(true, "t-a", "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich", "PUT 200: geschrieben, Inhalt gleich"),
      probe(true, "t-b", "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich (nur Schlüsselreihenfolge anders)", "PUT 200: geschrieben, Inhalt gleich"),
      probe(false, "t-b", "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich", "PUT 409: nicht geschrieben (Kandidat lehnt ab)"),
      probe(false, "t-c", "lesbar über die API (200)", "timeout"),
      probe(false, "t-c", "lesbar (mindestens ein Betrieb in der Ablage)", "kein Betrieb"),
      "MIGRATIONSPROBE: 3/6",
    ].join("\n"), z);
    expect(r.zeilen.slice(2, -2)).toEqual([
      "Räume (kern:): 2 · Altform bestand:: 1",
      "BESTANDEN R01 [Betrieb 2/3]: lesbar über die API (200), 3 Betrieb(e) [3P/0A/1E,1P/2A/0E,0P/0A/0E] HTTP 200",
      "BESTANDEN R01: unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich PUT 200: geschrieben, Inhalt gleich",
      "BESTANDEN R02: unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich (nur Schlüsselreihenfolge anders) PUT 200: geschrieben, Inhalt gleich",
      "FEHLGESCHLAGEN R02: unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich PUT 409: nicht geschrieben (Kandidat lehnt ab)",
      "FEHLGESCHLAGEN R03: lesbar über die API (200) Fehlerklasse ZEITGRENZE",
      "FEHLGESCHLAGEN R03: lesbar (mindestens ein Betrieb in der Ablage), kein Betrieb",
      "MIGRATIONSPROBE: 3/6",
    ]);
  });

  it("abgleich: JSON-Zeile und gezählte Pfadzeilen (kein Pfad im Bericht)", () => {
    const z = new K.Zuordnung();
    const r = K.berichtBauen("abgleich", [
      "fehlend: centric/x.json", "fehlend: centric/y.json", "abweichend: centric/z.json",
      "nach dem Start geändert: centric/w.json", "nach dem Start entfernt: centric/v.json",
      '{"gleich":10,"abweichend":1,"fehlend":2,"nachStart":2,"ausgelassen":3,"ok":false}',
    ].join("\n"), z, { exit: 1 });
    expect(r.zeilen.slice(3, -2)).toEqual([
      "Abgleich: gleich=10 abweichend=1 fehlend=2 nachStart=2 ausgelassen=3 ok=nein",
      "Pfadzeilen: fehlend=2 abweichend=1 nach dem Start geändert=1 nach dem Start entfernt=1",
    ]);
    expect(r.entfernt).toBe(0);
  });

  it("abgleich: JSON mit falschen Schlüsseln, Typen oder langen Zahlen wird entfernt", () => {
    const bauen = (/** @type {string} */ j) => K.berichtBauen("abgleich", j, new K.Zuordnung()).zeilen[2];
    const gut = { gleich: 1, abweichend: 0, fehlend: 0, nachStart: 0, ausgelassen: 0, ok: true };
    expect(bauen(JSON.stringify(gut))).toMatch(/^Abgleich: gleich=1/);
    for (const schlecht of [
      { ...gut, extra: "Max Mustermann" }, { ...gut, gleich: 12345678 }, { ...gut, gleich: -1 }, { ...gut, gleich: 1.5 }, { ...gut, gleich: "5" },
      { ...gut, ok: "ja" }, { gleich: 1 }, [1, 2], null,
    ]) expect(bauen(JSON.stringify(schlecht)), JSON.stringify(schlecht)).toBe(K.ENTFERNT);
    expect(bauen("{kaputt}")).toBe(K.ENTFERNT);
  });

  it("startprotokoll: nur Zahlen und feste Wörter; Pfad und Text weg", () => {
    const z = new K.Zuordnung();
    const r = K.berichtBauen("startprotokoll", [
      "Herkunft: X-Forwarded-For wird von 2 vertrauten Einträgen angenommen.",
      "Schreibhalt: Kanal bereit (höchstens 5000 ms je Halt)",
      "Widerrufbuch: 4 Einträge, 2 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 3 Marken, 1 Regime-Marken angelegt",
      "Konto-Widerrufbuch: 1 gesperrte Konten, 2 entzogene Beziehungen, 3 aus der Ablage eingesammelt, 4 in der Ablage nachgezogen, 5 Läufe angehoben"
        + "; Faktoren: 6 Pflicht, 7 nach Rücksprung gesperrt, 8 verbrauchte Wiederherstellungscodes, 9 Faktoren nachgezogen"
        + "; Passwörter: 10 abgelöste im Buch, 11 in der Ablage zurückgesetzt",
      "Löschbuch: 3 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt",
      "Verlustbuch: 5 eingelöste Fälle geprüft, kein Befund, 1 unlesbare Zeilen",
      "Sicherungsschlüssel: Zustandsverzeichnis nutzbar (xyz)",
      "Löschlauf: 3 Testräume geprüft, 1 gelöscht, 0 Fehler",
      "Funktionen: a /api/a, b /api/b",
      "CENTRIC läuft auf Port 3000, Daten: /data",
      "WARNUNG Konto-Widerrufbuch: 1 Konto/Konten trugen ein abgelöstes Passwort — Text",
      "FEHLER Löschbuch beim Start: kaputt",
      "KRITISCH Zustandsverzeichnis: nicht beschreibbar (CENTRIC_ZUSTAND). Kein Zugang",
      "WARNUNG etwas Unbekanntes",
    ].join("\n"), z);
    expect(r.zeilen.slice(2)).toEqual([
      "Herkunft: X-Forwarded-For wird von 2 vertrauten Einträgen angenommen",
      "Schreibhalt: Kanal bereit (höchstens 5000 ms je Halt)",
      "Widerrufbuch: 4 Einträge, 2 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 3 Marken, 1 Regime-Marken angelegt",
      "Konto-Widerrufbuch: 1 gesperrte Konten, 2 entzogene Beziehungen, 3 aus der Ablage eingesammelt, 4 in der Ablage nachgezogen, 5 Läufe angehoben"
        + "; Faktoren: 6 Pflicht, 7 nach Rücksprung gesperrt, 8 verbrauchte Wiederherstellungscodes, 9 Faktoren nachgezogen"
        + "; Passwörter: 10 abgelöste im Buch, 11 in der Ablage zurückgesetzt",
      "Löschbuch: 3 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt",
      "Verlustbuch: 5 eingelöste Fälle geprüft, kein Befund, 1 unlesbare Zeilen",
      "Sicherungsschlüssel: Zustandsverzeichnis nutzbar",
      "Löschlauf: 3 Testräume geprüft, 1 gelöscht, 0 Fehler",
      K.ENTFERNT,
      "CENTRIC läuft auf Port 3000, Daten: [PFAD ENTFERNT]",
      "WARNUNG Konto-Widerrufbuch: [Text gekürzt]",
      "FEHLER Löschbuch: [Text gekürzt]",
      "KRITISCH Zustandsverzeichnis: [Text gekürzt]",
      K.ENTFERNT,
      "Zeilen: 14, davon ENTFERNT: 2, davon mit Stufenwort: 1", "Räume: 0",
    ]);
  });
});

/* ============================================================================================================== */
describe("Lockvogel: nichts aus der Eingabe kommt durch", () => {
  for (const [quelle, text] of SZENEN) {
    it(`${quelle}: Bericht ohne Lockvogel, Mail, Pfad, lange Ziffernfolge`, () => {
      const r = K.berichtBauen(quelle, text, new K.Zuordnung());
      expect(leckFrei(r.bericht), r.bericht).toEqual([]);
      expect(K.ausgabeErlaubt(r.zeilen)).toBe(true);
    });
  }

  it("Räume erscheinen nur als Alias (auch ein Raum namens __proto__, constructor, toString)", () => {
    const z = new K.Zuordnung();
    const raeume = ["__proto__", "constructor", "toString", "hasOwnProperty", "t-a: 3 Betrieb(e), typeof id: string=3"];
    const text = raeume.map((r) => `OK     ${r}: 1 Betrieb(e), typeof id: string=1`).join("\n");
    const r = K.berichtBauen("betriebskennungen", text, z);
    expect(r.zeilen.filter((l) => l.startsWith("OK "))).toEqual(["OK R01: 1 Betrieb(e), typeof id: string=1", "OK R02: 1 Betrieb(e), typeof id: string=1",
      "OK R03: 1 Betrieb(e), typeof id: string=1", "OK R04: 1 Betrieb(e), typeof id: string=1", "OK R05: 1 Betrieb(e), typeof id: string=1"]);
    expect(z.karte.get("__proto__")).toBe("R01");
    expect(Object.keys({})).toEqual([]);   // Object.prototype nicht verschmutzt
    expect(r.bericht).not.toMatch(/proto|constructor|toString/);
  });

  it("feindliche Zeilen: ANSI, Steuerzeichen, Unicode-Ähnlichkeiten, Zeilentrenner, Doppelungen -> [ENTFERNT]", () => {
    const feindlich = [
      "\u001b[31mFEHLER Anna Beispiel\u001b[0m",
      "OK     t-a: 2 Betrieb(e), typeof id: string=2\u2028Anna Beispiel",
      "OK     t-a: ٢ Betrieb(e), typeof id: string=2",                  // arabisch-indische Ziffer
      "OK     t-a: 2 Betrieb(e), typeof id: string=2 Anna Beispiel",   // Anhang
      "ＯＫ     t-a: 2 Betrieb(e), typeof id: string=2",               // Vollbreitenbuchstaben
      "OK     t-a: 12345678 Betrieb(e), typeof id: string=2",          // 8 Stellen
      "OK     t-a: 2 Betrieb(e), typeof id: string=2\u0000",
      "FEHLER t-a: nicht lesbar (x)\nAnna Beispiel Folgezeile",
    ];
    const r = K.berichtBauen("betriebskennungen", feindlich.join("\n"), new K.Zuordnung());
    const koerper = r.zeilen.slice(2, -2);
    // Nur die erste Zeile des letzten Falls ist eine echte Zeile der Positivliste; ihre Folgezeile und alle anderen entfallen.
    expect(koerper).toEqual([...Array(7).fill(K.ENTFERNT), "FEHLER R01: nicht lesbar, Fehlerklasse SONSTIGE", K.ENTFERNT]);
    expect(leckFrei(r.bericht)).toEqual([]);
    expect(r.bericht).not.toMatch(/Beispiel|Anna|٢|ＯＫ/);
  });

  it("jede Zeile, die in keine Regel passt, wird [ENTFERNT]; ENTFERNT-Zeilen mit Stufenwort werden gezählt", () => {
    const r = K.berichtBauen("startprotokoll", ["Hallo Welt", "WARNUNG irgendwas Neues", "FEHLER Max Mustermann", "  KRITISCH eingerückt", "Warnung klein", "Löschlauf: 3 Testräume geprüft, 1 gelöscht, 0 Fehler"].join("\n"), new K.Zuordnung());
    expect(r.zeilen.slice(2, -2)).toEqual([K.ENTFERNT, K.ENTFERNT, K.ENTFERNT, K.ENTFERNT, K.ENTFERNT, "Löschlauf: 3 Testräume geprüft, 1 gelöscht, 0 Fehler"]);
    expect(r.entfernt).toBe(5);
    expect(r.entferntMitStufe).toBe(3);
    expect(r.zeilen.at(-2)).toBe("Zeilen: 6, davon ENTFERNT: 5, davon mit Stufenwort: 3");
  });

  it("Zeilen einer anderen Quelle sind für diese Quelle unbekannt", () => {
    const r = K.berichtBauen("betriebskennungen", "Löschlauf: 3 Testräume geprüft, 1 gelöscht, 0 Fehler", new K.Zuordnung());
    expect(r.zeilen[2]).toBe(K.ENTFERNT);
  });
});

/* ============================================================================================================== */
describe("Fehlertexte nur als Klasse", () => {
  const faelle = /** @type {Array<[string, string]>} */ ([
    ["ENOENT: no such file or directory, open '/x/y'", "DATEI_FEHLT"], ["EACCES: permission denied", "ZUGRIFF_VERWEIGERT"],
    ["Unexpected token < in JSON at position 0", "FORMAT"], ["Frist 30000 ms überschritten", "ZEITGRENZE"], ["The operation was aborted due to timeout", "ZEITGRENZE"],
    ["fetch failed", "NETZ"], ["connect ECONNREFUSED 127.0.0.1:3012", "NETZ"], ["Raumsperre belegt", "SPERRE"],
    ["Max Mustermann kunde@firma.de", "SONSTIGE"], ["", "SONSTIGE"],
  ]);
  for (const [text, klasse] of faelle) it(`"${text.slice(0, 30)}" -> ${klasse}`, () => expect(K.fehlerKlasse(text)).toBe(klasse));
  it("jede Klasse steht in der festen Liste", () => { for (const [t] of faelle) expect(K.FEHLERKLASSEN).toContain(K.fehlerKlasse(t)); });
  it("Wert ohne Zeichenkette (undefined, Objekt) bleibt eine Klasse", () => { expect(K.fehlerKlasse(undefined)).toBe("SONSTIGE"); expect(K.fehlerKlasse({ a: 1 })).toBe("SONSTIGE"); });
});

/* ============================================================================================================== */
describe("Zweite Schicht: Ausgabeprüfung (Vokabular)", () => {
  it("lässt echte Berichtszeilen durch", () => {
    expect(K.ausgabeErlaubt(["OK R01: 2 Betrieb(e), typeof id: string=2", "BESTANDEN R12 [Betrieb 1/2]: lesbar über die API (200), 2 Betrieb(e) [3P/0A/1E,1P/2A/0E] HTTP 200", K.ENTFERNT])).toBe(true);
  });
  it("lehnt Klarnamen, Mailadressen, Pfade, Domänen, lange Ziffern, unbekannte Wörter und Sonderzeichen ab", () => {
    for (const schlecht of [
      "Max Mustermann", "OK Anna: 2 Betrieb(e)", "kunde@firma.de", "/home/max/daten", "C:\\Users\\max", "https://example.org", "example.com", "12345678", "49170123456789",
      "OK R1: 2", "OK R12345: 2", "OK r01: 2", "FEHLER R01: Müller", "BESTANDEN R01 \u202e", "OK R01 \u001b[31m", "Zeile\u2028Zwei", "x".repeat(2100), "R01\u00a0R02", "ＯＫ R01", "٢",
    ]) expect(K.ausgabeErlaubt([schlecht]), JSON.stringify(schlecht)).toBe(false);
  });
  it("eine einzige unzulässige Zeile genügt", () => { expect(K.ausgabeErlaubt(["OK R01", "OK R02", "Anna"])).toBe(false); });
  it("jede Regel-Ausgabe der Szenen besteht (Vokabular deckt alle Regeln)", () => {
    for (const [q, t] of SZENEN) expect(K.ausgabeErlaubt(K.berichtBauen(q, t, new K.Zuordnung()).zeilen), q).toBe(true);
  });
});

/* ============================================================================================================== */
describe("Zuordnung: stabil, nur lokal, Modus 600", () => {
  it("Alias stabil über Läufe und Quellen; neue Räume bekommen den nächsten", () => {
    const dir = neu("zu-stabil"); const datei = path.join(dir, "zuordnung.json");
    const a = cli(["betriebskennungen", "--zuordnung", datei], "OK     raum-a: 1 Betrieb(e), typeof id: string=1\nOK     raum-b: 1 Betrieb(e), typeof id: string=1\n");
    expect(a.status).toBe(0);
    const b = cli(["migrationsprobe", "--zuordnung", datei], probe(true, "raum-b", "unveränderter Schreibzyklus", "") + "\n" + probe(true, "raum-c", "unveränderter Schreibzyklus", "") + "\n");
    expect(b.status).toBe(0);
    expect(a.stdout).toContain("OK R01:"); expect(a.stdout).toContain("OK R02:");
    expect(b.stdout).toContain("BESTANDEN R02:"); expect(b.stdout).toContain("BESTANDEN R03:");
    const c = cli(["betriebskennungen", "--zuordnung", datei], "OK     raum-a: 1 Betrieb(e), typeof id: string=1\n");
    expect(c.stdout).toContain("OK R01:");
    expect(a.stdout).toBe(cli(["betriebskennungen", "--zuordnung", datei], "OK     raum-a: 1 Betrieb(e), typeof id: string=1\nOK     raum-b: 1 Betrieb(e), typeof id: string=1\n").stdout);   // bestimmt
  });

  it.skipIf(!POSIX)("Datei hat Modus 600; die Datei enthält die Schlüssel, der Bericht nicht; stderr bleibt leer", () => {
    const dir = neu("zu-modus"); const datei = path.join(dir, "z.json");
    const r = cli(["betriebskennungen", "--zuordnung", datei], "OK     geheim-raum-xyz: 1 Betrieb(e), typeof id: string=1\n");
    expect(r.status).toBe(0);
    expect(statSync(datei).mode & 0o777).toBe(0o600);
    expect(readFileSync(datei, "utf8")).toContain("geheim-raum-xyz");
    expect(r.stdout + r.stderr).not.toContain("geheim-raum-xyz");
    expect(r.stderr).toBe("");
  });

  it.skipIf(!POSIX)("lehnt eine Zuordnung mit Gruppen- oder Weltrechten ab (Exit 3, kein Bericht)", () => {
    const dir = neu("zu-644"); const datei = path.join(dir, "z.json");
    writeFileSync(datei, JSON.stringify({ fassung: 1, raeume: [["a", "R01"]] }), { mode: 0o600 });
    for (const modus of [0o644, 0o640, 0o604, 0o660, 0o666]) {
      chmodSync(datei, modus);
      const r = cli(["betriebskennungen", "--zuordnung", datei], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
      expect(r.status, modus.toString(8)).toBe(3);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("MODUS");
    }
  });

  it.skipIf(!POSIX)("lehnt einen Link als Zuordnung ab", () => {
    const dir = neu("zu-link"); const echt = path.join(dir, "echt.json"); const link = path.join(dir, "link.json");
    writeFileSync(echt, JSON.stringify({ fassung: 1, raeume: [] }), { mode: 0o600 }); symlinkSync(echt, link);
    const r = cli(["betriebskennungen", "--zuordnung", link], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
    expect(r.status).toBe(3); expect(r.stdout).toBe("");
  });

  it("lehnt eine Zuordnung im Repository oder in einem Arbeitsbaum (Ordner mit .git) ab", () => {
    const imRepo = path.join(WURZEL, "k4-zuordnung-test-nie-anlegen.json");
    const r = cli(["betriebskennungen", "--zuordnung", imRepo], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
    expect(r.status).toBe(3); expect(r.stdout).toBe(""); expect(r.stderr).toContain("IM_REPOSITORY");
    const fremd = neu("fremder-baum"); mkdirSync(path.join(fremd, ".git"));
    const r2 = cli(["betriebskennungen", "--zuordnung", path.join(fremd, "z.json")], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
    expect(r2.status).toBe(3); expect(r2.stderr).toContain("IM_REPOSITORY");
  });

  it("lehnt kaputte oder doppelte Zuordnungen ab", () => {
    const dir = neu("zu-kaputt");
    const faelle = [["k1", "{kaputt"], ["k2", JSON.stringify({ fassung: 2, raeume: [] })], ["k3", JSON.stringify({ fassung: 1, raeume: [["a", "R01"], ["b", "R01"]] })],
      ["k4", JSON.stringify({ fassung: 1, raeume: [["a", "Anna"]] })], ["k5", JSON.stringify({ fassung: 1, raeume: [["a", "R01"], ["a", "R02"]] })], ["k6", JSON.stringify({ fassung: 1, raeume: [["a"]] })]];
    for (const [n, inhalt] of faelle) {
      const datei = path.join(dir, n + ".json"); writeFileSync(datei, inhalt, { mode: 0o600 });
      const r = cli(["betriebskennungen", "--zuordnung", datei], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
      expect(r.status, n).toBe(3); expect(r.stdout).toBe("");
    }
  });

  it("Ordner der Zuordnung fehlt -> Exit 3 (es wird kein Ordner angelegt)", () => {
    const r = cli(["betriebskennungen", "--zuordnung", path.join(T, "gibt-es-nicht", "z.json")], "OK     a: 1 Betrieb(e), typeof id: string=1\n");
    expect(r.status).toBe(3);
  });

  it("wird nur gespeichert, wenn der Bericht entsteht (Ausgabeprüfung gescheitert -> Datei unverändert)", () => {
    const dir = neu("zu-nur-bei-bericht"); const datei = path.join(dir, "z.json");
    const r = cli(["betriebskennungen", "--zuordnung", datei], "");   // leere Eingabe -> kein Bericht
    expect(r.status).toBe(1); expect(r.stdout).toBe("");
    expect(() => statSync(datei)).toThrow();
  });
});

/* ============================================================================================================== */
describe("Grenzen und Randfälle", () => {
  it("leere oder nur aus Leerzeilen bestehende Eingabe: kein Bericht, nie ‚sauber‘ (Exit 1)", () => {
    const dir = neu("leer"); const datei = path.join(dir, "z.json");
    for (const e of ["", "\n\n  \n"]) { const r = cli(["startprotokoll", "--zuordnung", datei], e); expect(r.status).toBe(1); expect(r.stdout).toBe(""); }
  });
  it("CRLF wird wie LF behandelt", () => {
    const r = K.berichtBauen("betriebskennungen", "OK     a: 1 Betrieb(e), typeof id: string=1\r\nABBRUCH Isolation\r\n", new K.Zuordnung());
    expect(r.zeilen.slice(2, -2)).toEqual(["OK R01: 1 Betrieb(e), typeof id: string=1", "ABBRUCH Isolation"]);
  });
  it("Zeile über 2000 Zeichen und Zeilen jenseits von 5000 werden [ENTFERNT] (Stufenwort am Anfang bleibt sichtbar)", () => {
    const lang = "WARNUNG " + "x".repeat(2100);
    const viele = Array.from({ length: 5003 }, () => "ABBRUCH Isolation").join("\n");
    const r = K.berichtBauen("startprotokoll", lang + "\n" + viele, new K.Zuordnung());
    expect(r.zeilen[2]).toBe(K.ENTFERNT);
    expect(r.entferntMitStufe).toBe(1);
    expect(r.entfernt).toBe(1 + 5003);   // „ABBRUCH Isolation“ gehört nicht zur Liste des Startprotokolls
    const r2 = K.berichtBauen("migrationsprobe", viele, new K.Zuordnung());
    expect(r2.entfernt).toBe(3);   // 5003 Zeilen, ab Index 5000 gelten sie als zu viele
  });
  it("Eingabe über 1 MiB: Exit 2, nichts auf stdout", () => {
    const r = cli(["startprotokoll", "--zuordnung", path.join(neu("gross"), "z.json")], "a\n".repeat(600000));
    expect(r.status).toBe(2); expect(r.stdout).toBe("");
  });
  it("Aufruffehler: Exit 2 mit festem Text, nie Eingabetext", () => {
    const dir = neu("aufruf"); const z = path.join(dir, "z.json");
    const faelle = [[], ["unbekannt", "--zuordnung", z], ["startprotokoll"], ["startprotokoll", "--zuordnung"], ["startprotokoll", "--zuordnung", z, "--exit", "256"],
      ["startprotokoll", "--zuordnung", z, "--exit", "-1"], ["startprotokoll", "--zuordnung", z, "--exit", "1x"], ["startprotokoll", "--zuordnung", z, "--bogus", "1"],
      ["startprotokoll", "--zuordnung", z, "--zuordnung", z], ["__proto__", "--zuordnung", z], ["startprotokoll", "--zuordnung", z, "--datei", path.join(dir, "gibt-es-nicht")]];
    for (const a of faelle) { const r = cli(a, "Anna Beispiel\n"); expect(r.status, JSON.stringify(a)).toBe(2); expect(r.stdout).toBe(""); expect(r.stderr).not.toContain("Anna"); }
  });
  it("--datei liest die Eingabe aus einer Datei; --exit erscheint im Kopf", () => {
    const dir = neu("datei"); const eingabe = path.join(dir, "e.txt"); writeFileSync(eingabe, "ABBRUCH Isolation\n");
    const r = cli(["betriebskennungen", "--zuordnung", path.join(dir, "z.json"), "--datei", eingabe, "--exit", "3"]);
    expect(r.status).toBe(0);
    expect(r.stdout.split("\n").slice(0, 4)).toEqual(["K4-BERICHT Fassung 1", "Quelle: betriebskennungen", "Exit: 3", "ABBRUCH Isolation"]);
  });
  it("ungültiges UTF-8 führt nicht zu Durchlass", () => {
    const dir = neu("utf8"); const eingabe = path.join(dir, "e.bin");
    writeFileSync(eingabe, Buffer.concat([Buffer.from("OK     t-"), Buffer.from([0xff, 0xfe]), Buffer.from(": 1 Betrieb(e), typeof id: string=1\nAnna\n")]));
    const r = cli(["betriebskennungen", "--zuordnung", path.join(dir, "z.json"), "--datei", eingabe]);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/Anna|\ufffd/);
  });
  it("kein Stacktrace, kein Eingabetext auf stderr bei unerwarteten Eingaben", () => {
    const r = cli(["abgleich", "--zuordnung", path.join(neu("fest"), "z.json")], '{"gleich":1}\n{"__proto__":{"x":1}}\n');
    expect(r.stderr).not.toMatch(/at |Error/);
  });
  it("Bestimmtheit: gleiche Eingabe, gleiche Zuordnung, gleicher Bericht (keine Uhrzeit)", () => {
    for (const [q, t] of SZENEN) {
      expect(K.berichtBauen(q, t, new K.Zuordnung()).bericht, q).toBe(K.berichtBauen(q, t, new K.Zuordnung()).bericht);
    }
  });
  it("Quelltext: kein Netz, kein Kindprozess, keine Umgebungsvariable, nur Dateien der Zuordnung werden geschrieben", () => {
    const code = QUELLE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const verboten of [/node:(child_process|http|https|http2|net|dns|tls|dgram|worker_threads|vm)/, /\bfetch\s*\(/, /process\.env/, /\beval\s*\(/, /new Function/, /\brequire\s*\(/, /writeFileSync|appendFileSync|createWriteStream|mkdirSync|rmSync/])
      expect(code, String(verboten)).not.toMatch(verboten);
    expect(code).toContain("openSync(tmp");
  });
  it("Formtreue: die Zeilenformate der Werkzeuge stehen noch so im Quelltext der Werkzeuge", () => {
    const lies = (/** @type {string} */ p) => readFileSync(path.join(WURZEL, p), "utf8");
    const bk = lies("deploy/betriebskennungen-pruefen.mjs");
    for (const s of ["Betrieb(e), typeof id:", "BETRIEBSKENNUNGEN:", "nicht lesbar (", "keine Betriebsliste", "ABBRUCH Isolation", "NO-GO für den Wechsel bis zur Entscheidung", "alle Kennungen Zeichenketten", "nichts belegt"]) expect(bk, s).toContain(s);
    const mp = lies("deploy/migrationsprobe-lokal.mjs");
    for (const s of ["BESTANDEN      ", "FEHLGESCHLAGEN ", "Räume (kern:)", "Altform bestand:", "MIGRATIONSPROBE:", "[Betrieb ${i + 1}/${mand.length}]", "lesbar über die API (200), ${mand.length} Betrieb(e) [${zahlen}]",
      "unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich", "(nur Schlüsselreihenfolge anders)", "lesbar (mindestens ein Betrieb in der Ablage)", "`HTTP ${g.s}`"]) expect(mp, s).toContain(s);
    const mr = lies("deploy/migrationsprobe-regeln.mjs");
    for (const s of ["geschrieben, Inhalt ${gleich ? \"gleich\" : \"UNGLEICH\"}", "nicht geschrieben (Kandidat lehnt ab)", "Schreiben fehlgeschlagen"]) expect(mr, s).toContain(s);
    const ab = lies("deploy/deploy-abgleich.mjs");
    for (const s of ["nach dem Start entfernt: ", "nach dem Start geändert: ", "fehlend: ", "abweichend: ", "{ gleich, abweichend, fehlend, nachStart, ausgelassen, ok }"]) expect(ab, s).toContain(s);
    const sv = lies("server.mjs");
    for (const s of ["Herkunft: X-Forwarded-For wird von", "Schreibhalt: Kanal bereit (höchstens", "Widerrufbuch: ${r.eintraege} Einträge", "Konto-Widerrufbuch: ${r.konten} gesperrte Konten", "Löschbuch: ${lb.raeume} Räume geprüft",
      "Verlustbuch: ${p.geprueft} eingelöste Fälle geprüft, kein Befund", "Sicherungsschlüssel: Zustandsverzeichnis nutzbar", "CENTRIC läuft auf Port ${PORT}, Daten:", "Löschlauf: ${v.geprueft} Testräume geprüft"]) expect(sv, s).toContain(s);
  });
});

/* ============================================================================================================== */
describe("Echte Werkzeuge -> Wrapper (synthetische Ablage, Lockvogel-Raumnamen)", () => {
  const sha = (/** @type {string} */ s) => createHash("sha256").update(s).digest("hex");
  it("deploy/betriebskennungen-pruefen.mjs: Ausgabe des echten Werkzeugs, Raumnamen nur als Alias", () => {
    const daten = path.join(T, "scratchpad", "daten-mig-k4bericht"); mkdirSync(path.join(daten, "centric"), { recursive: true });
    const ablegen = (/** @type {string} */ key, /** @type {any} */ d) => writeFileSync(path.join(daten, "centric", dateiname(key)), JSON.stringify({ fassung: 1, etag: "e", typ: "json", metadata: {}, daten: d }));
    const bestand = (/** @type {any[]} */ mandanten) => ({ version: 9, stand: 0, tarife: [], rechnungen: [], protokoll: [], mandanten });
    ablegen("bestand:t-mueller-praxis-dr-schmidt", bestand([{ id: "m1", name: "Anna Beispiel GmbH", personen: [] }, { id: 7, name: "Anna Zwei", personen: [] }]));
    ablegen("bestand:t-zweiter-raum-geheim", bestand([{ id: "m1", name: "X", personen: [] }]));
    const w = spawnSync(process.execPath, [path.join(WURZEL, "deploy", "betriebskennungen-pruefen.mjs"), daten], { encoding: "utf8", timeout: 60000, env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    expect(w.stdout).toContain("mueller");       // das echte Werkzeug nennt den Raum im Klartext ...
    expect(w.status).toBe(1);                    // ... und meldet den Zahl-Kennung-Befund
    const r = cli(["betriebskennungen", "--zuordnung", path.join(neu("echt-bk"), "z.json"), "--exit", String(w.status)], w.stdout + w.stderr);
    expect(r.status).toBe(0);
    expect(leckFrei(r.stdout), r.stdout).toEqual([]);
    expect(r.stdout).not.toMatch(/geheim|zweiter|Beispiel|Zwei/i);
    expect(r.stdout).toContain("Exit: 1");
    expect(r.stdout).toMatch(/NO-GO R0\d: 2 Betrieb\(e\), typeof id: number=1, string=1/);
    expect(r.stdout).toMatch(/OK R0\d: 1 Betrieb\(e\), typeof id: string=1/);
    expect(r.stdout).toContain("BETRIEBSKENNUNGEN: 2 Raum/Räume gelesen, 1 Befund(e), NO-GO für den Wechsel bis zur Entscheidung");
    expect(r.stdout).toContain("Ablage: Dateien unter [PFAD ENTFERNT]");   // die Meldung der Ablageschicht trägt den Pfad
    expect(r.stdout).toContain("davon ENTFERNT: 0");   // keine Zeile des echten Werkzeugs ging verloren
  });

  it("deploy/deploy-abgleich.mjs: JSON-Zeile des echten Werkzeugs und gezählte Pfadzeilen", () => {
    const sicherung = neu("abgl-sicherung"), daten = neu("abgl-daten");
    mkdirSync(path.join(daten, "centric"), { recursive: true });
    writeFileSync(path.join(daten, "centric", "gleich-mueller.json"), "abc");
    writeFileSync(path.join(daten, "centric", "anders-schmidt.json"), "xyz");
    writeFileSync(path.join(sicherung, "MANIFEST.json"), JSON.stringify({ dateien: [
      { pfad: "centric/gleich-mueller.json", bytes: 3, sha256: sha("abc") },
      { pfad: "centric/anders-schmidt.json", bytes: 3, sha256: sha("nicht-xyz") },
      { pfad: "centric/weg-firma-beispiel.json", bytes: 3, sha256: sha("abc") },
    ] }));
    const w = spawnSync(process.execPath, [path.join(WURZEL, "deploy", "deploy-abgleich.mjs"), sicherung, daten], { encoding: "utf8", timeout: 60000 });
    expect(w.status).toBe(1);
    expect(w.stderr).toContain("schmidt");
    const r = cli(["abgleich", "--zuordnung", path.join(neu("echt-abgl"), "z.json"), "--exit", "1"], w.stderr + w.stdout);
    expect(r.status).toBe(0);
    expect(leckFrei(r.stdout), r.stdout).toEqual([]);
    expect(r.stdout).toContain("Abgleich: gleich=1 abweichend=1 fehlend=1 nachStart=0 ausgelassen=0 ok=nein");
    expect(r.stdout).toContain("Pfadzeilen: fehlend=1 abweichend=1 nach dem Start geändert=0 nach dem Start entfernt=0");
    expect(r.stdout).toContain("davon ENTFERNT: 0");
  });
});

/* ============================================================================================================== */
/* Mutationen: Der Wrapper wird verändert (Kopie in einem eigenen Ordner), ein Klarname wird eingeschleust; der
   Lockvogel-Lauf muss rot werden. Ergebnis je Mutant: "sauber" (nicht erkannt = Testlücke), "leck" (Lockvogel im Bericht,
   vom Test selbst erkannt) oder "abgelehnt" (die zweite Schicht oder ein Schutz hat den Bericht verweigert). */
describe("Mutationen: ein eingeschleuster Klarname muss rot werden", () => {
  /** @param {string} name @param {Array<[string, string]>} aenderungen */
  const mutant = async (name, aenderungen) => {
    let code = QUELLE;
    for (const [von, zu] of aenderungen) {
      expect(code.split(von).length - 1, `Anker ${name}: ${von.slice(0, 50)}`).toBe(1);
      code = code.replace(von, () => zu);
    }
    const dir = neu(`mutant-${name}`); mkdirSync(path.join(dir, "werkzeug"), { recursive: true });
    const datei = path.join(dir, "werkzeug", "k4-bericht.mjs"); writeFileSync(datei, code);
    return import(/* @vite-ignore */ pathToFileURL(datei).href);
  };
  /** Lockvogel-Lauf: "sauber" | "leck" | "abgelehnt". */
  const lauf = (/** @type {any} */ mod) => {
    let abgelehnt = false;
    for (const [q, t] of SZENEN) {
      let r;
      try { r = mod.berichtBauen(q, t, new mod.Zuordnung()); } catch { abgelehnt = true; continue; }
      if (leckFrei(r.bericht).length) return "leck";
    }
    return abgelehnt ? "abgelehnt" : "sauber";
  };
  /** Direkter Test der einzelnen Schutzfunktionen (unabhängig vom Szenenlauf). Liefert die Zahl der Verletzungen. */
  const schutz = (/** @type {any} */ mod) => {
    let v = 0;
    for (const schlecht of ["Max Mustermann", "kunde@firma.de", "/home/max/daten", "12345678", "OK Anna: 2 Betrieb(e)"]) if (mod.ausgabeErlaubt([schlecht])) v++;
    const z = new mod.Zuordnung(); if (z.alias("a") !== z.alias("a")) v++;
    if (!/^R\d\d$/.test(z.alias("b"))) v++;
    return v;
  };
  const M_ECHO = ["${z.alias(m[2])}: ${m[3]} Betrieb(e), typeof id", "${m[2]}: ${m[3]} Betrieb(e), typeof id"];
  const M_ZWEITE_SCHICHT = ["  if (!ausgabeErlaubt(alle)) throw new Error(\"AUSGABE\");", ""];

  it("Original: sauber, Schutzfunktionen ohne Verletzung", () => { expect(lauf(K)).toBe("sauber"); expect(schutz(K)).toBe(0); });

  it("M1 Raumname statt Alias: die zweite Schicht lehnt den Bericht ab", async () => {
    expect(lauf(await mutant("m1", [M_ECHO]))).toBe("abgelehnt");
  });
  it("M1+M5 Raumname statt Alias UND zweite Schicht weg: der Lockvogel steht im Bericht (vom Test erkannt)", async () => {
    expect(lauf(await mutant("m1m5", [M_ECHO, M_ZWEITE_SCHICHT]))).toBe("leck");
  });
  it("M2 Fehlertext statt Klasse (+ zweite Schicht weg): Leck", async () => {
    const m = await mutant("m2", [['  return "SONSTIGE";', "  return t;"], M_ZWEITE_SCHICHT]);
    expect(lauf(m)).toBe("leck");
  });
  it("M2 allein: die zweite Schicht lehnt ab", async () => {
    expect(lauf(await mutant("m2b", [['  return "SONSTIGE";', "  return t;"]]))).toBe("abgelehnt");
  });
  it("M3 Ziffernfolgen unbegrenzt (+ zweite Schicht weg): Leck; allein: abgelehnt", async () => {
    const A = ['const Z = "(\\\\d{1,7})";', 'const Z = "(\\\\d+)";'];
    expect(lauf(await mutant("m3", [A, M_ZWEITE_SCHICHT]))).toBe("leck");
    expect(lauf(await mutant("m3b", [A]))).toBe("abgelehnt");
  });
  it("M4 unbekannte Zeilen werden durchgereicht (+ zweite Schicht weg): Leck; allein: abgelehnt", async () => {
    const A = ["      zeilen.push(ENTFERNT);\n    } else if", "      zeilen.push(rein);\n    } else if"];
    expect(lauf(await mutant("m4", [A, M_ZWEITE_SCHICHT]))).toBe("leck");
    expect(lauf(await mutant("m4b", [A]))).toBe("abgelehnt");
  });
  it("M5 Pfadzeile durchgereicht (+ zweite Schicht weg): Leck", async () => {
    const A = ["{ re: ABGLEICH_PFADZEILE, bau: (m) => ({ zaehle: m[1] }) }", "{ re: ABGLEICH_PFADZEILE, bau: (m) => m[0] }"];
    expect(lauf(await mutant("m5", [A, M_ZWEITE_SCHICHT]))).toBe("leck");
  });
  it("M6 Startprotokoll: Text der Warnung durchgereicht (+ zweite Schicht weg): Leck", async () => {
    const A = ["bau: (m) => `${m[1]} ${m[2]}: [Text gekürzt]` }", "bau: (m) => m[0] }"];
    expect(lauf(await mutant("m6", [A, M_ZWEITE_SCHICHT]))).toBe("leck");
  });
  it("M7 Migrationsprobe: Fehlertext durchgereicht (+ zweite Schicht weg): Leck", async () => {
    const A = ["const probeRest = (rest) => (rest && rest.trim() ? ` Fehlerklasse ${fehlerKlasse(rest)}` : \"\");", "const probeRest = (rest) => (rest ? ` ${rest}` : \"\");"];
    expect(lauf(await mutant("m7", [A, M_ZWEITE_SCHICHT]))).toBe("leck");
  });
  it("M8 zweite Schicht lässt alles durch: die Schutzprobe wird rot", async () => {
    const m = await mutant("m8", [["export function ausgabeErlaubt(/** @type {string[]} */ zeilen) {", "export function ausgabeErlaubt(/** @type {string[]} */ zeilen) {\n  return true;"]]);
    expect(schutz(m)).toBeGreaterThan(0);
  });
  it("M9 Vokabular mit Namen erweitert: die Schutzprobe wird rot", async () => {
    const m = await mutant("m9", [['  "betriebskennungen", "migrationsprobe",', '  "Max", "Mustermann", "betriebskennungen", "migrationsprobe",']]);
    expect(schutz(m)).toBeGreaterThan(0);
  });
  it("M10 Alias nicht gespeichert: nicht stabil -> Schutzprobe rot", async () => {
    expect(schutz(await mutant("m10", [["    this.karte.set(schluessel, a);\n", ""]]))).toBeGreaterThan(0);
  });
  it.skipIf(!POSIX)("M11 Zuordnung mit Modus 644 gespeichert: rot", async () => {
    const m = await mutant("m11", [['fd = openSync(tmp, "wx", 0o600);', 'fd = openSync(tmp, "wx", 0o644);'], ['if (process.platform !== "win32") chmodSync(ziel, 0o600);', ""]]);
    const dir = neu("m11-ziel"); const ziel = path.join(dir, "z.json");
    const old = process.umask(0o022);
    try { const z = new m.Zuordnung(); z.alias("a"); m.zuordnungSpeichern(ziel, z); } finally { process.umask(old); }
    expect(statSync(ziel).mode & 0o077).not.toBe(0);   // Mutant erzeugt die Verletzung, die Prüfung des Originals (oben) sie nicht zulässt
    const z0 = new K.Zuordnung(); z0.alias("a"); const ziel0 = path.join(dir, "orig.json"); K.zuordnungSpeichern(ziel0, z0);
    expect(statSync(ziel0).mode & 0o077).toBe(0);
  });
  it.skipIf(!POSIX)("M12 Laden prüft den Modus nicht: eine Datei mit Weltrechten wird akzeptiert -> rot", async () => {
    const m = await mutant("m12", [["    if ((st.mode & 0o077) !== 0) throw new ZuordnungFehler(\"MODUS\");\n", ""]]);
    const dir = neu("m12-ziel"); const ziel = path.join(dir, "z.json");
    writeFileSync(ziel, JSON.stringify({ fassung: 1, raeume: [] }), { mode: 0o600 }); chmodSync(ziel, 0o666);
    expect(() => K.zuordnungLaden(ziel)).toThrow();       // Original lehnt ab
    expect(() => m.zuordnungLaden(ziel)).not.toThrow();   // Mutant nicht: die Probe erkennt ihn
  });
  it("M13 Prüfung 'nicht im Repository' entfernt: rot", async () => {
    const m = await mutant("m13", [['throw new ZuordnungFehler("IM_REPOSITORY");\n  // Auch', 'void 0;\n  // Auch'], ['if (existsSync(path.join(d, ".git"))) throw new ZuordnungFehler("IM_REPOSITORY");', ""]]);
    const fremd = neu("m13-baum"); mkdirSync(path.join(fremd, ".git"));
    expect(() => K.zuordnungPfad(path.join(fremd, "z.json"))).toThrow();
    expect(() => m.zuordnungPfad(path.join(fremd, "z.json"))).not.toThrow();
  });
});
