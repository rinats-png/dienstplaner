/* ==========================================================================
   W26 / W10 — Intelligence F1–F6, F8, F9 + Befunde 18.02 & 82

   Prüft:
     - 18.02: Notschalter-Status (Aus- und Aktiv-Zustand) in Verwaltung →
       Einstellungen → Intelligence: Steuerung und Transparenz (`KiSteuerung`),
       inkl. booleschem Server-Feld `kiNotschalterAktiv` in GET /api/bestand.
     - 82 / 54-F5: Nachrichten-Werkstatt `de/en/pl/tr`-Sprachauswahl,
       Option-A-Freigabehinweis (ohne muttersprachliche Zertifizierung;
       fail-closed bei `geprueft: false`) und Pflicht-Entwurfskennzeichnung.
     - 54-F1..F6, 54-F8, 54-F9: FE/BE-Anbindung, fail-closed
       Pflicht-Entwurfskennzeichnung und Demo-403-Guards (rein lokal, 0 Netz,
       keine BE-02-Gates geöffnet).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { KiSteuerung, KI_STEUERUNG_TEXTE } from "../src/ansichten/ki-steuerung.jsx";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { Erklaerung } from "../src/ansichten/intelligence/Erklaerer.jsx";
import { AusfallVorschlag } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { WerkstattEntwurf, WerkstattFormular, WERKSTATT_TEXTE } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { FragenAntwort } from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import { HilfeFrageAnsicht, HILFE_TEXTE } from "../src/ansichten/hilfe-frage.jsx";
import { NACHRICHTEN_SPRACHEN, UEBERSETZUNG_FREIGABE_HINWEIS, UEBERSETZUNG_HINWEIS } from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { TRANSPARENZ_ROLLEN } from "../server/lib/intelligence/transparenz.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const TAG = "2026-12-28";

const STAND_AUS = {
  kiSteuerung: {
    betrieb: { an: false, am: AM, vonRolle: "leitung", vonPerson: "lt" },
    funktionen: {},
    betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung", vonPerson: "lt" },
    pause: { aktiv: false, am: AM, vonRolle: "leitung", vonPerson: "lt" },
    protokoll: [],
  },
};

const sitzVon = (rolle, einstellungen = STAND_AUS) => ({
  rolle,
  person: { id: "p1", rolle, vorname: "Test", nachname: "Person" },
  mandant: { id: "m1", einstellungen, personen: [] },
});

const AKT = { setzeKiSteuerung: () => {}, setzeKiPause: () => {}, verlangeKiPause: () => {} };

afterEach(() => {
  auswertungSchalterSetzen(null);
  delete process.env.CENTRIC_KI_NOTSCHALTER;
});

describe("18.02: Notschalter-Anzeige im Aus- und Aktiv-Zustand (Verwaltung → Intelligence)", () => {
  it("auswertungSchalterSetzen übernimmt kiNotschalterAktiv strikt boolesch (Vorgabe false)", () => {
    expect(auswertungAn("kiNotschalterAktiv")).toBe(false);
    for (const wert of ["true", 1, null, undefined, {}, "aus"]) {
      auswertungSchalterSetzen({ kiNotschalterAktiv: wert });
      expect(auswertungAn("kiNotschalterAktiv"), JSON.stringify(wert)).toBe(false);
    }
    auswertungSchalterSetzen({ kiNotschalterAktiv: true });
    expect(auswertungAn("kiNotschalterAktiv")).toBe(true);
    auswertungSchalterSetzen({ kiNotschalterAktiv: false });
    expect(auswertungAn("kiNotschalterAktiv")).toBe(false);
  });

  it("zeigt den Betreiber-Notschalter für Leitung, Planung und Betriebsrat im Aus- und Aktiv-Zustand ohne neue Schalter/Knöpfe", () => {
    for (const rolle of TRANSPARENZ_ROLLEN) {
      auswertungSchalterSetzen({ kiNotschalterAktiv: false });
      const htmlAus = renderToStaticMarkup(h(KiSteuerung, { sitz: sitzVon(rolle), akt: AKT }));
      expect(htmlAus, `${rolle} aus`).toContain(`${KI_STEUERUNG_TEXTE.notschalter}: ${KI_STEUERUNG_TEXTE.notschalterAus}`);
      expect(htmlAus, `${rolle} aus`).toContain(KI_STEUERUNG_TEXTE.notschalterAusHinweis);
      expect(htmlAus, `${rolle} aus`).not.toContain(KI_STEUERUNG_TEXTE.notschalterAktivPill);

      auswertungSchalterSetzen({ kiNotschalterAktiv: true });
      const htmlAn = renderToStaticMarkup(h(KiSteuerung, { sitz: sitzVon(rolle), akt: AKT }));
      expect(htmlAn, `${rolle} aktiv`).toContain(`${KI_STEUERUNG_TEXTE.notschalter}: ${KI_STEUERUNG_TEXTE.notschalterAktiv}`);
      expect(htmlAn, `${rolle} aktiv`).toContain(KI_STEUERUNG_TEXTE.notschalterAktivHinweis);
      expect(htmlAn, `${rolle} aktiv`).toContain(KI_STEUERUNG_TEXTE.notschalterAktivPill);

      // Keine zusätzlichen Bedienknöpfe/Schalter durch die Nur-Lese-Anzeige des Notschalters
      expect((htmlAn.match(/role="switch"/g) || []).length, `${rolle} switches`).toBe((htmlAus.match(/role="switch"/g) || []).length);
      expect((htmlAn.match(/<button/g) || []).length, `${rolle} buttons`).toBe((htmlAus.match(/<button/g) || []).length);
    }

    for (const rolle of ["mitarbeiter", "subplaner", "betreiber", "kunde"]) {
      expect(renderToStaticMarkup(h(KiSteuerung, { sitz: sitzVon(rolle), akt: AKT, notschalterAktiv: true })), rolle).toBe("");
    }
  });

  it("bleibt bei prozess=aus fail-closed und kennt keine Umgebungsvariablennamen", () => {
    const html = renderToStaticMarkup(h(KiSteuerung, { sitz: sitzVon("leitung"), akt: AKT, prozess: "aus", notschalterAktiv: true }));
    expect(html).toContain(KI_STEUERUNG_TEXTE.nichtVerfuegbar);
    expect(html).not.toContain(KI_STEUERUNG_TEXTE.notschalter);
    const q = lies("src/ansichten/ki-steuerung.jsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(q).not.toMatch(/process\.env|CENTRIC_|fetch\s*\(|XMLHttpRequest|anthropic|openai|claude/i);
  });
});

describe("82 / 54-F5: Nachrichten-Werkstatt de/en/pl/tr & Option-A-Transparenz", () => {
  const katalog = {
    verfuegbar: true,
    sprachen: [...NACHRICHTEN_SPRACHEN],
    stichworte: { min: 3, max: 200 },
    vorlagen: [{ id: "planaenderung", titel: "Planänderung", parameter: ["datum", "einheit"] }],
  };

  it("bietet genau de, en, pl und tr in der Sprachauswahl an", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    const html = renderToStaticMarkup(h(WerkstattFormular, {
      rolle: "leitung",
      katalog,
      einheiten: [{ id: "e1", name: "Bereich Nord" }],
      dienstarten: [],
      eingaben: { vorlage: "planaenderung", datum: TAG, monat: "", dienstart: "", einheit: "e1", stichworte: "", sprache: "tr" },
      busy: false,
      meldung: "",
      ergebnis: null,
      kopiert: false,
      onEingabe() {},
      onLos() {},
      onText() {},
      onKopieren() {},
    }));
    for (const [code, label] of [["de", "Deutsch"], ["en", "Englisch"], ["pl", "Polnisch"], ["tr", "Türkisch"]]) {
      expect(html, code).toMatch(new RegExp(`<option value="${code}"(?: selected="")?>${label}</option>`));
    }
  });

  it("zeigt den Option-A-Freigabehinweis auch dann, wenn hinweis leer fehlt, plus deutsche Originalfassung (und fail-closed bei geprueft: false)", () => {
    const mitHinweis = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        vorlage: { id: "planaenderung", titel: "Planänderung" },
        entwurf: { betreff: "Plan değişikliği", text: "Merhaba." },
        empfaenger: [],
        herkunft: { herkunft: "systemgestuetzt" },
        sprache: "tr",
        uebersetzung: { status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: false, hinweis: UEBERSETZUNG_FREIGABE_HINWEIS },
        original: { betreff: "Planänderung", text: "Guten Tag." },
      },
    }));
    expect(mitHinweis).toContain(UEBERSETZUNG_FREIGABE_HINWEIS);
    expect(mitHinweis).toContain('data-uebersetzung-geprueft="true"');
    expect(mitHinweis).toContain('data-muttersprachlich-freigegeben="false"');
    expect(mitHinweis).toContain(WERKSTATT_TEXTE.original);
    expect(mitHinweis).toContain("Guten Tag.");

    const ohneHinweisText = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "planer",
      ergebnis: {
        status: "ok",
        vorlage: { id: "planaenderung", titel: "Planänderung" },
        entwurf: { betreff: "Zmiana w grafiku", text: "Dzień dobry." },
        empfaenger: [],
        herkunft: { herkunft: "systemgestuetzt" },
        sprache: "pl",
        uebersetzung: { status: "vorformuliert", geprueft: true },
      },
    }));
    expect(ohneHinweisText).toContain(UEBERSETZUNG_FREIGABE_HINWEIS);
    expect(ohneHinweisText).toContain('data-uebersetzung-geprueft="true"');
    expect(ohneHinweisText).toContain('data-muttersprachlich-freigegeben="false"');

    const ungeprueftOhneHinweis = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "planer",
      ergebnis: {
        status: "ok",
        vorlage: { id: "planaenderung", titel: "Planänderung" },
        entwurf: { betreff: "Zmiana w grafiku", text: "Dzień dobry." },
        empfaenger: [],
        herkunft: { herkunft: "systemgestuetzt" },
        sprache: "pl",
        uebersetzung: { status: "vorformuliert", geprueft: false },
      },
    }));
    expect(ungeprueftOhneHinweis).toContain(UEBERSETZUNG_HINWEIS);
    expect(ungeprueftOhneHinweis).toContain('data-uebersetzung-geprueft="false"');

    const freitextOhneModell = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        vorlage: { id: "freitext", titel: "Hinweis der Planung" },
        entwurf: { betreff: "Hinweis der Planung", text: "Guten Tag." },
        empfaenger: [],
        herkunft: { herkunft: "systemgestuetzt" },
        sprache: "en",
        uebersetzung: { status: "nicht_verfuegbar", geprueft: false, hinweis: UEBERSETZUNG_HINWEIS },
      },
    }));
    expect(freitextOhneModell).toContain(WERKSTATT_TEXTE.uebersetzungFehlt);
  });

  it("erzwingt Pflicht-Entwurfskennzeichnung für Modelltexte (fail-closed bei fehlender Kennzeichnung oder veroeffentlicht: true)", () => {
    const ungeprueft = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        vorlage: { id: "freitext", titel: "Hinweis der Planung" },
        entwurf: { betreff: "Hinweis der Planung", text: "Textvorschlag." },
        empfaenger: [],
        herkunft: { herkunft: "ki" },
        modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: false } },
      },
    }));
    expect(ungeprueft).toContain("KI-unterstützt erstellt");
    expect(ungeprueft).toContain(WERKSTATT_TEXTE.entwurfUngeprueft);

    for (const modell of [
      { status: "fertig" },
      { status: "fertig", kennzeichnung: { kiGestuetzt: true } },
      { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: false } },
      { status: "fertig", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true } },
    ]) {
      const abgelehnt = renderToStaticMarkup(h(WerkstattEntwurf, {
        rolle: "leitung",
        ergebnis: {
          status: "ok",
          vorlage: { id: "freitext", titel: "Hinweis der Planung" },
          entwurf: { betreff: "Geheimbetreff", text: "Ungekennzeichneter Text" },
          empfaenger: [],
          herkunft: { herkunft: "ki" },
          modell,
        },
      }));
      expect(abgelehnt, JSON.stringify(modell)).toContain(WERKSTATT_TEXTE.fehler);
      expect(abgelehnt, JSON.stringify(modell)).not.toContain("Ungekennzeichneter Text");
    }
  });
});

describe("Pflicht-Entwurfskennzeichnung für F1, F2, F3, F6 & F9", () => {
  it("54-F1/F2 (Erklaerer): rendert Modellzusammenfassung nur mit gültiger Entwurfskennzeichnung + Hinweis", () => {
    const ok = renderToStaticMarkup(h(Erklaerung, {
      ergebnis: {
        saetze: ["Satz"],
        befunde: [],
        zusammenfassung: {
          verfuegbar: true,
          text: "Erklaerender Entwurfstext.",
          hinweis: "Nur als Entwurf.",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      },
    }));
    expect(ok).toContain("KI-Entwurf (nicht veröffentlicht):");
    expect(ok).toContain("Erklaerender Entwurfstext.");
    expect(ok).toContain("Nur als Entwurf.");

    for (const kennzeichnung of [undefined, { kiGestuetzt: true }, { kiGestuetzt: true, entwurf: true, veroeffentlicht: true }]) {
      const aus = renderToStaticMarkup(h(Erklaerung, {
        ergebnis: {
          saetze: ["Satz"],
          befunde: [],
          zusammenfassung: { verfuegbar: true, text: "VERBOTEN_TEXT", kennzeichnung },
        },
      }));
      expect(aus).not.toContain("VERBOTEN_TEXT");
    }
  });

  it("54-F3 (AusfallVorschlag): rendert Modellzusammenfassung nur mit Entwurfskennzeichnung (ohne verbotenes KI-Wort im Modul)", () => {
    const basis = {
      ergebnisse: [{ personId: "x1", datum: TAG, name: "Xaver", status: "ok", direkt: [], nahe: [] }],
    };
    const ok = renderToStaticMarkup(h(AusfallVorschlag, {
      rolle: "leitung",
      ergebnis: {
        ...basis,
        zusammenfassung: {
          verfuegbar: true,
          text: "Vorschlagstext fuer die Planung.",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      },
    }));
    expect(ok).toContain("Sprachvorschlag (Entwurf, nicht veröffentlicht):");
    expect(ok).toContain("Vorschlagstext fuer die Planung.");

    for (const kennzeichnung of [undefined, { kiGestuetzt: false, entwurf: true, veroeffentlicht: false }, { kiGestuetzt: true, entwurf: true, veroeffentlicht: true }]) {
      const aus = renderToStaticMarkup(h(AusfallVorschlag, {
        rolle: "leitung",
        ergebnis: { ...basis, zusammenfassung: { verfuegbar: true, text: "VERBOTEN_F3", kennzeichnung } },
      }));
      expect(aus).not.toContain("VERBOTEN_F3");
    }
  });

  it("54-F6 (FragenAnDaten): rendert Modelltext nur mit Entwurfskennzeichnung und Herkunft", () => {
    const basis = {
      status: "ok",
      abfrage: { id: "frei_am_tag", titel: "Freie Personen" },
      antwort: { personen: [{ name: "Mara Aktiv" }] },
      herkunft: {
        antwort: { text: "Systemgestützt erstellt" },
        modellText: { text: "KI-unterstützt erstellt" },
      },
    };
    const ok = renderToStaticMarkup(h(FragenAntwort, {
      rolle: "leitung",
      ergebnis: {
        ...basis,
        modell: { status: "fertig", text: "Kurzer Entwurf.", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true } },
      },
    }));
    expect(ok).toContain("Sprachvorschlag (Entwurf, nicht veröffentlicht):");
    expect(ok).toContain("Kurzer Entwurf.");
    expect(ok).toContain("KI-unterstützt erstellt");
    expect(ok).toContain("Systemgestützt erstellt");

    for (const kennzeichnung of [undefined, { kiGestuetzt: true, entwurf: false }, { kiGestuetzt: true, entwurf: true, veroeffentlicht: true }]) {
      const aus = renderToStaticMarkup(h(FragenAntwort, {
        rolle: "leitung",
        ergebnis: { ...basis, modell: { status: "fertig", text: "VERBOTEN_F6", kennzeichnung } },
      }));
      expect(aus).not.toContain("VERBOTEN_F6");
    }
  });

  it("54-F9 (HilfeFrage): blendet unzureichend gekennzeichnete Modellantworten fail-closed aus, behält Hilfetexte", () => {
    const passagen = [{ id: "h1", titel: "Dienstplan", text: "Im Reiter Plan." }];
    const ok = renderToStaticMarkup(h(HilfeFrageAnsicht, {
      modus: "an",
      frage: "Wo ist der Plan?",
      setFrage() {},
      zustand: "fertig",
      fehler: null,
      onSenden() {},
      ergebnis: {
        ok: true,
        keinTreffer: false,
        passagen,
        modell: { status: "fertig", text: "Hilfe-Entwurf.", kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true } },
      },
    }));
    expect(ok).toContain(HILFE_TEXTE.entwurf);
    expect(ok).toContain("Hilfe-Entwurf.");

    for (const kennzeichnung of [undefined, { kiGestuetzt: true }, { kiGestuetzt: true, entwurf: true, veroeffentlicht: true }]) {
      const aus = renderToStaticMarkup(h(HilfeFrageAnsicht, {
        modus: "an",
        frage: "Wo ist der Plan?",
        setFrage() {},
        zustand: "fertig",
        fehler: null,
        onSenden() {},
        ergebnis: {
          ok: true,
          keinTreffer: false,
          passagen,
          modell: { status: "fertig", text: "VERBOTEN_F9", kennzeichnung },
        },
      }));
      expect(aus).not.toContain("VERBOTEN_F9");
      expect(aus).toContain("Dienstplan");
    }
  });
});

describe("Demo-403-Guards & FE/BE-Anbindung (F1–F6, F8, F9)", () => {
  it("BE und FE sichern F1–F6 und F8 gegen Demo-Zugriffe ab; F4 bleibt deterministisch; F9 bleibt regelbasiert auch in Demo nutzbar", () => {
    for (const datei of [
      "server/funktionen/erklaerer.mjs",
      "server/funktionen/ausfallvorschlag.mjs",
      "server/funktionen/nachrichtenwerkstatt.mjs",
      "server/funktionen/fragendaten.mjs",
      "server/funktionen/schichtmodell-analyse.mjs",
    ]) {
      const q = lies(datei);
      expect(q, datei).toMatch(/s\.demo === true/);
      expect(q, datei).toMatch(/FREMD\(s\)\)/);
    }

    for (const [datei, wächter] of [
      ["src/ansichten/intelligence/Erklaerer.jsx", "istDemoErklaerer"],
      ["src/ansichten/intelligence/AusfallVorschlag.jsx", "istDemoAusfall"],
      ["src/ansichten/intelligence/NachrichtenWerkstatt.jsx", "istDemoWerkstatt"],
      ["src/ansichten/intelligence/FragenAnDaten.jsx", "istDemoFragen"],
      ["src/ansichten/automatisierung/Modellvergleich.jsx", "!istDemo"],
    ]) {
      expect(lies(datei), datei).toContain(wächter);
    }

    const leitstand = lies("src/komponenten/leitstand-hinweise.jsx");
    expect(leitstand).toContain('auswertungAn("leitstandHinweise")');
    expect(leitstand).toContain("Feste Regeln ohne KI");
    const daten = lies("server/funktionen/daten.mjs");
    expect(daten).toMatch(/leitstandHinweiseAn\(\) \? \{ leitstandHinweise: true \}/);
    expect(daten).toContain("kiNotschalterAktiv: kiNotschalterGreift(s.bestand, eigenerBestandG.id)");

    // F9 (W09-Dateien nur lesend geprüft): kein Demo-403-Blocker, da regelbasierte Suche im Hilfekorpus auch für Demo vorgesehen ist.
    const hilfe = lies("server/funktionen/hilfe.mjs");
    expect(hilfe).not.toMatch(/FREMD\(s\)/);
  });
});

describe("HTTP-End-to-End (lokal, synthetisch): 18.02, 82 & Demo-403", () => {
  let wurzel, laden, daten, erklaererMod, ausfallMod, werkstattMod, fragenMod, schichtMod, kontoSchreiben, ablageSchluessel, B;
  let T = {};
  let nr = 0;

  const anfrage = async (handler, pfad, { rumpf, token, methode = "POST" } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.90.${Math.floor(nr / 250)}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }));
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzungAnlegen(code, rolle, personId, mandantId, raum, extra = {}) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`, bestand: raum, rolle, person: personId, betrieb: 0, mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
      ...extra,
    });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    return a.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-w10-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w26-w10-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const k of ["erklaerer", "ausfallvorschlag", "nachrichtenwerkstatt", "fragendaten", "gutachten"]) {
      schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 100000 };
    }
    daten = (await import("../server/funktionen/daten.mjs")).default;
    erklaererMod = await import("../server/funktionen/erklaerer.mjs");
    ausfallMod = await import("../server/funktionen/ausfallvorschlag.mjs");
    werkstattMod = await import("../server/funktionen/nachrichtenwerkstatt.mjs");
    fragenMod = await import("../server/funktionen/fragendaten.mjs");
    schichtMod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    const betrieb = {
      id: "m1",
      name: "Synthetik W10",
      bundesland: "HB",
      tarif: "enterprise",
      anker: "2026-01-05",
      zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
      einheiten: [{ id: "e1", name: "Bereich Nord", versatzTage: 0 }],
      qualifikationen: [],
      dienstarten: [
        { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
        { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      ],
      personen: [
        { id: "lt", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "ma", vorname: "Mara", nachname: "Aktiv", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      krankmeldungen: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {
        ruhezeit: 11,
        maxFolge: 6,
        kiSteuerung: {
          betrieb: { an: true, am: AM },
          betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
          funktionen: Object.fromEntries(["F1", "F2", "F3", "F5", "F6", "F8"].map((id) => [id, { an: true, am: AM }])),
        },
      },
    };
    await B.bestandSchreiben(laden(), "w10-raum", { version: 9, mandanten: [betrieb] }, { durch: "W10" });

    T.lt = await sitzungAnlegen("W10A-LLLL-0001", "leitung", "lt", "m1", "w10-raum");
    T.demo = await sitzungAnlegen("W10D-LLLL-0002", "leitung", "lt", "m1", "w10-raum", { demo: true });
  }, 120000);

  afterAll(async () => {
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("18.02: GET /api/bestand meldet kiNotschalterAktiv=false (frei) bzw. true (gesperrt), nie für Demo", async () => {
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    const frei = await anfrage(daten, "/api/bestand", { methode: "GET", token: T.lt });
    expect(frei.status).toBe(200);
    expect(frei.json.kiNotschalterAktiv).toBe(false);

    process.env.CENTRIC_KI_NOTSCHALTER = "w10-raum/m1";
    const gesperrt = await anfrage(daten, "/api/bestand", { methode: "GET", token: T.lt });
    expect(gesperrt.status).toBe(200);
    expect(gesperrt.json.kiNotschalterAktiv).toBe(true);

    const demo = await anfrage(daten, "/api/bestand", { methode: "GET", token: T.demo });
    expect(demo.status).toBe(200);
    expect(Object.hasOwn(demo.json, "kiNotschalterAktiv")).toBe(false);
    delete process.env.CENTRIC_KI_NOTSCHALTER;
  });

  it("82: GET /api/nachrichtenwerkstatt/status liefert de/en/pl/tr; POST liefert Option-A-Freigabe + Hinweis", async () => {
    const st = await anfrage((req) => werkstattMod.nachrichtenwerkstattBehandeln(req, true), "/api/nachrichtenwerkstatt/status", {
      methode: "GET", token: T.lt,
    });
    expect(st.status).toBe(200);
    expect(st.json.verfuegbar).toBe(true);
    expect(st.json.sprachen).toEqual(["de", "en", "pl", "tr"]);

    const en = await anfrage((req) => werkstattMod.nachrichtenwerkstattBehandeln(req, true), "/api/nachrichtenwerkstatt", {
      token: T.lt,
      rumpf: { vorlage: "planaenderung", datum: "2099-03-04", einheit: "e1", sprache: "tr" },
    });
    expect(en.status).toBe(200);
    expect(en.json.sprache).toBe("tr");
    expect(en.json.uebersetzung).toEqual({
      status: "vorformuliert",
      geprueft: true,
      muttersprachlichFreigegeben: false,
      hinweis: UEBERSETZUNG_FREIGABE_HINWEIS,
    });
    expect(en.json.original).toBeTruthy();
    expect(en.json.gesendet).toBe(false);
  });

  it("Demo-403-Guard greift serverseitig bei F1/F2, F3, F5, F6 und F8", async () => {
    expect((await anfrage((req) => erklaererMod.erklaererBehandeln(req, true), "/api/erklaerer/status", { methode: "GET", token: T.demo })).status).toBe(403);
    expect((await anfrage((req) => ausfallMod.ausfallvorschlagBehandeln(req, true), "/api/ausfallvorschlag/status", { methode: "GET", token: T.demo })).status).toBe(403);
    expect((await anfrage((req) => werkstattMod.nachrichtenwerkstattBehandeln(req, true), "/api/nachrichtenwerkstatt/status", { methode: "GET", token: T.demo })).status).toBe(403);
    expect((await anfrage((req) => fragenMod.fragendatenBehandeln(req, true), "/api/fragendaten/status", { methode: "GET", token: T.demo })).status).toBe(403);
    expect((await anfrage((req) => schichtMod.schichtmodellAnalyseBehandeln(req), "/api/schichtmodell-analyse", { token: T.demo, rumpf: {} })).status).toBe(403);
  });
});
