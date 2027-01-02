/* WP-I30/I31 Rest: Oberfläche der Nachrichten-Werkstatt (F5) und der Fragen an Daten (F6) — Karten, Einhängepunkt, Texte. Darstellend geprüft (kein Browser). */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WerkstattEntwurf, WerkstattFormular, NachrichtenWerkstattKarte, WERKSTATT_TEXTE, WERKSTATT_ROLLEN, werkstattAnfrage, werkstattFrei, werkstattAusfuehren, werkstattFehlerText } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { FragenAntwort, FragenFormular, FragenKarte, FRAGEN_TEXTE, FRAGEN_ROLLEN, fragenAnfrage, fragenFrei, fragenAusfuehren } from "../src/ansichten/intelligence/FragenAnDaten.jsx";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { herkunftKennzeichnung, herkunftAusAntwort } from "../server/lib/intelligence/herkunft.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const nichtsGezeigt = () => new Promise(() => {});
const KATALOG = { verfuegbar: true, sprachen: ["de", "en", "pl", "tr"], stichworte: { min: 3, max: 200 },
  vorlagen: [{ id: "schichtwechsel", titel: "Schichtwechsel", parameter: ["datum", "dienstart", "einheit"] }, { id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht", parameter: ["monat"] },
    { id: "freitext", titel: "Hinweis der Planung", parameter: ["stichworte"] }] };
const EINGABEN = { vorlage: "", datum: "", monat: "", dienstart: "", einheit: "", stichworte: "", sprache: "de" };
const entwurf = (anfrage) => nachrichtenEntwurf({ sitzung: S.leitung, anfrage, heute: HEUTE, ladeBestand: async () => bestand(betrieb()), schalter: AN, funktionenFreigegeben: ["F5"] });
const mitHerkunft = (r, herkunft = herkunftAusAntwort(r)) => ({ ...r, herkunft: herkunftKennzeichnung({ herkunft }) });

describe("WerkstattEntwurf (Anzeige der Serverantwort)", () => {
  it("nur Leitung und Planung; jede andere Rolle und jede Nicht-Antwort bekommt nichts", async () => {
    const e = mitHerkunft(await entwurf({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" }));
    expect(WERKSTATT_ROLLEN).toEqual(["leitung", "planer"]);
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "betreiber", "kunde", "", undefined, null]) expect(renderToStaticMarkup(h(WerkstattEntwurf, { rolle, ergebnis: e })), String(rolle)).toBe("");
    for (const ergebnis of [null, undefined, {}, { status: "ok" }, "x", 5]) expect(renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis })), JSON.stringify(ergebnis)).toBe("");
  });
  it("zeigt Betreff, Text, Herkunft „Systemgestützt erstellt“, Empfänger, den Hinweis, dass nichts gesendet wird, und keinen Versand-Knopf", async () => {
    const e = mitHerkunft(await entwurf({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" }));
    const m = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: e }));
    for (const w of ["Dienstplan November 2026 veröffentlicht", "Guten Tag, der Dienstplan ist veröffentlicht.", "Systemgestützt erstellt", "Anna Weberknecht", WERKSTATT_TEXTE.nichtGesendet, WERKSTATT_TEXTE.kopieren])
      expect(m, w).toContain(w);
    expect(m).not.toMatch(/Senden|Versenden|Abschicken/);
    expect(m).not.toContain(WERKSTATT_TEXTE.tagesvorlage);
  });
  it("Tagesvorlage: sagt deutlich, dass alle Beschäftigten des Bereichs gemeint sind, nicht nur die Eingeteilten", async () => {
    const e = mitHerkunft(await entwurf({ vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1" }));
    expect(renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "planer", ergebnis: e }))).toContain(WERKSTATT_TEXTE.tagesvorlage);
  });
  it("eigene Änderung am Text: die Herkunft wird „… und manuell bearbeitet“; ohne Änderung bleibt sie", async () => {
    const e = mitHerkunft(await entwurf({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" }));
    const m = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: e, bearbeitetText: "Mein eigener Text." }));
    expect(m).toContain("Systemgestützt erstellt und manuell bearbeitet"); expect(m).toContain("Mein eigener Text.");
    const ki = mitHerkunft(await entwurf({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" }), "ki");
    expect(renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ki }))).toContain("KI-unterstützt erstellt");
    expect(renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ki, bearbeitetText: "x" }))).toContain("KI-unterstützt und manuell bearbeitet");
  });
  it("Übersetzung: Option-A-Freigabehinweis (ohne muttersprachliche Zertifizierung) und die deutsche Fassung daneben", async () => {
    const e = mitHerkunft(await entwurf({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11", sprache: "pl" }));
    const m = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: e }));
    for (const w of ["Opublikowano grafik pracy: listopad 2026", e.uebersetzung.hinweis, WERKSTATT_TEXTE.original, "Guten Tag, der Dienstplan ist veröffentlicht."]) expect(m, w).toContain(w);
  });
  it("Ablehnung wird in Worten gesagt, ohne Entwurf und ohne Empfänger; Schadtext nur als Text", async () => {
    const b = bestand(betrieb()); b.mandanten[0].einstellungen = { planFreigabePflicht: true }; b.mandanten[0].freigaben = {};
    const e = await nachrichtenEntwurf({ sitzung: S.leitung, anfrage: { vorlage: "schichtwechsel", datum: "2026-12-05", dienstart: "F", einheit: "e1" }, heute: HEUTE, ladeBestand: async () => b, schalter: AN, funktionenFreigegeben: ["F5"] });
    const m = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: e }));
    expect(m).toContain(WERKSTATT_TEXTE.entwurfTag); expect(m).not.toMatch(/textarea|Wer die Nachricht/);
    const bose = { status: "ok", vorlage: { id: "x" }, entwurf: { betreff: "<img src=x onerror=alert(1)>", text: "<script>alert(1)</script>" }, empfaenger: [{ personId: "k1", name: "<b>Fett</b>" }], herkunft: { herkunft: "systemgestuetzt" } };
    const s = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: bose }));
    expect(s).not.toMatch(/<img|<script|<b>/);
    expect(s).not.toMatch(/\bk1\b/); expect(s).not.toContain("personId"); /* die Kennung der Person erscheint nie */
  });
});

describe("werkstattAnfrage / werkstattAusfuehren / Karte", () => {
  const V = KATALOG.vorlagen;
  it("baut nur wohlgeformte Anfragen, nie ein weiteres Feld; Deutsch trägt keine Sprachangabe", () => {
    expect(werkstattAnfrage(V[0], KATALOG.stichworte, { ...EINGABEN, datum: "2026-11-04", dienstart: "F", einheit: "e1" })).toEqual({ vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1" });
    expect(werkstattAnfrage(V[1], KATALOG.stichworte, { ...EINGABEN, monat: "2026-11", sprache: "en" })).toEqual({ vorlage: "dienstplan_veroeffentlicht", monat: "2026-11", sprache: "en" });
    expect(werkstattAnfrage(V[2], KATALOG.stichworte, { ...EINGABEN, stichworte: "  Teamsitzung  ", datum: "2026-11-04", einheit: "e1" })).toEqual({ vorlage: "freitext", stichworte: "Teamsitzung" });
    for (const [v, e] of [[V[0], { ...EINGABEN, datum: "04.11.2026", dienstart: "F", einheit: "e1" }], [V[0], { ...EINGABEN, datum: "2026-11-04", einheit: "e1" }], [V[1], { ...EINGABEN, monat: "2026-13" }],
      [V[2], { ...EINGABEN, stichworte: "ab" }], [V[2], { ...EINGABEN, stichworte: "x".repeat(201) }], [null, EINGABEN], [{ id: 1, parameter: [] }, EINGABEN], [V[0], null], [V[0], { datum: 5 }]])
      expect(werkstattAnfrage(v, KATALOG.stichworte, e), JSON.stringify([v, e])).toBeNull();
  });
  it("nur ein ausdrückliches „ja“ des Servers zeigt die Karte", () => {
    expect(werkstattFrei(KATALOG)).toBe(true);
    for (const s of [null, undefined, {}, { verfuegbar: false }, { verfuegbar: "true" }, { verfuegbar: true }, { verfuegbar: 1, vorlagen: [] }, "ja", true, []]) expect(werkstattFrei(s), JSON.stringify(s)).toBe(false);
  });
  it("vor der Antwort des Servers wird nichts gezeigt (kein Platzhalter, kein Wort KI), für jede Rolle", () => {
    for (const rolle of ["mitarbeiter", "leitung", "planer", "betriebsrat", "kunde", "subplaner"]) expect(renderToStaticMarkup(h(NachrichtenWerkstattKarte, { rolle, status: nichtsGezeigt })), rolle).toBe("");
    expect(lies("src/ansichten/intelligence/NachrichtenWerkstatt.jsx")).toMatch(/if \(WERKSTATT_ROLLEN\.includes\(rolle\)\) status\(\)/);
  });
  it("das Formular: Felder je Vorlage, Bereiche ohne Pool, Sprachen; für andere Rollen leer", () => {
    const p = { rolle: "leitung", katalog: KATALOG, einheiten: [{ id: "e1", name: "Lindenhof" }, { id: "pool", name: "Springerpool", pool: true }, null], dienstarten: [{ id: "F", name: "Früh" }],
      eingaben: { ...EINGABEN, vorlage: "schichtwechsel" }, busy: false, meldung: "", ergebnis: null, kopiert: false, onEingabe() {}, onLos() {}, onText() {}, onKopieren() {} };
    const m = renderToStaticMarkup(h(WerkstattFormular, p));
    for (const w of [WERKSTATT_TEXTE.titel, WERKSTATT_TEXTE.datum, WERKSTATT_TEXTE.dienstart, WERKSTATT_TEXTE.einheit, "Lindenhof", "Früh", WERKSTATT_TEXTE.sprache, "Türkisch", WERKSTATT_TEXTE.knopf, 'type="date"']) expect(m, w).toContain(w);
    expect(m).not.toContain("Springerpool"); expect(m).not.toContain(WERKSTATT_TEXTE.stichworte);
    expect(renderToStaticMarkup(h(WerkstattFormular, { ...p, eingaben: { ...EINGABEN, vorlage: "freitext" } }))).toContain(WERKSTATT_TEXTE.stichworte);
    expect(renderToStaticMarkup(h(WerkstattFormular, { ...p, busy: true }))).toContain("disabled");
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "kunde", undefined]) expect(renderToStaticMarkup(h(WerkstattFormular, { ...p, rolle }))).toBe("");
  });
  it("Abfrage: 200 mit Entwurf oder Ablehnung zeigt sie; 400, 429, 500, kaputte Antwort und Ausnahme sagen es in Worten; ohne Anfrage wird nicht gerufen", async () => {
    const A = { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" };
    const ok = vi.fn(async () => ({ status: 200, daten: { status: "ok", entwurf: {} } }));
    expect(await werkstattAusfuehren(A, ok)).toEqual({ ergebnis: { status: "ok", entwurf: {} }, meldung: "" });
    expect((await werkstattAusfuehren(A, async () => ({ status: 200, daten: { status: "abgelehnt", text: "x" } }))).ergebnis).toMatchObject({ status: "abgelehnt" });
    for (const [antwort, erwartet] of [
      [{ status: 400 }, WERKSTATT_TEXTE.eingabe],
      [{ status: 402 }, WERKSTATT_TEXTE.kontingent],
      [{ status: 403 }, WERKSTATT_TEXTE.keineBerechtigung],
      [{ status: 404 }, WERKSTATT_TEXTE.nichtVerfuegbar],
      [{ status: 422 }, WERKSTATT_TEXTE.nichtVerarbeitbar],
      [{ status: 429 }, WERKSTATT_TEXTE.zuViele],
      [{ status: 503 }, WERKSTATT_TEXTE.zeitueberschreitung],
      [{ status: 504 }, WERKSTATT_TEXTE.zeitueberschreitung],
      [{ status: 500 }, WERKSTATT_TEXTE.fehler],
      [{ status: 200, daten: { status: "kaputt" } }, WERKSTATT_TEXTE.fehler],
      [{ status: 200 }, WERKSTATT_TEXTE.fehler],
      [undefined, WERKSTATT_TEXTE.fehler],
    ])
      expect(await werkstattAusfuehren(A, async () => antwort), JSON.stringify(antwort)).toEqual({ ergebnis: null, meldung: erwartet });
    expect(await werkstattAusfuehren(A, async () => { throw Object.assign(new Error("aborted"), { name: "AbortError" }); })).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.zeitueberschreitung });
    expect(await werkstattAusfuehren(A, async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); })).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.zeitueberschreitung });
    expect(werkstattFehlerText({ status: 402 })).not.toMatch(/API|Budget|Euro|€|\b402\b/i);
    expect(await werkstattAusfuehren(A, async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.fehler });
    const nie = vi.fn();
    expect(await werkstattAusfuehren(null, nie)).toEqual({ ergebnis: null, meldung: WERKSTATT_TEXTE.eingabe });
    expect(nie).not.toHaveBeenCalled();
  });
});

describe("Fragen an Daten (Anzeige)", () => {
  const frage = (f, o = {}) => frageAnDaten({ sitzung: S.leitung, frage: f, heute: HEUTE, ladeBestand: async () => bestand(betrieb()), schalter: AN, funktionenFreigegeben: ["F6"], ausgeschlossenAm: offenePersonenAm, ...o });
  const mitH = (r) => ({ ...r, herkunft: { antwort: herkunftKennzeichnung({ herkunft: "systemgestuetzt" }), modellText: null } });
  it("nur Leitung und Planung; jede andere Rolle und jede Nicht-Antwort bekommt nichts", async () => {
    const e = mitH(await frage("Wie ist die Besetzung am 04.11.2026?"));
    expect(FRAGEN_ROLLEN).toEqual(["leitung", "planer"]);
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "betreiber", "kunde", undefined, null]) expect(renderToStaticMarkup(h(FragenAntwort, { rolle, ergebnis: e })), String(rolle)).toBe("");
    for (const ergebnis of [null, undefined, "x", 5]) expect(renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis }))).toBe("");
  });
  it("jede Abfrage des Katalogs: Titel, Tabelle mit festen Spalten, Herkunft „Systemgestützt erstellt“; nichts von Gründen oder Abwesenheitsarten", async () => {
    const fragen = ["Wie ist die Besetzung am 04.11.2026?", "Wer ist am 05.11.2026 frei?", "Wie sind die Überstunden im November?", "Wer hat im November Urlaub?", "Wann sind meine nächsten Dienste?", "Welche Nachweise laufen bald ab?"];
    for (const f of fragen) {
      const r = mitH(await frage(f));
      expect(r.status, f).toBe("ok");
      const m = renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: r }));
      expect(m, f).toContain(r.abfrage.titel); expect(m, f).toContain("Systemgestützt erstellt");
      expect(m, f).not.toMatch(/Grippe|krank|Attest|Diagnose|Notiz|Grund|\bKI\b/);
    }
    expect(renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: mitH(await frage("Wie ist die Besetzung am 04.11.2026?")) }))).toMatch(/Früh[\s\S]*06:00–14:00/);
  });
  it("Ablehnung, keine passende Abfrage: Text und Beispiele; die Frage wird nicht wiederholt; Schadtext nur als Text; unbekannte Abfrage zeigt nur den Fehlertext", async () => {
    const a = await frage("Wer ist krank? ZEBRA-4711");
    const m = renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: a }));
    expect(m).toContain("Diese Frage wird nicht beantwortet."); expect(m).not.toContain("ZEBRA");
    const k = renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: await frage("Wie wird das Wetter?") }));
    expect(k).toContain("Wie ist die Besetzung am 03.11.?");
    const bose = { status: "ok", abfrage: { id: "frei_am_tag", titel: "<img src=x>" }, antwort: { personen: [{ name: "<script>x</script>", grund: "Grippe" }] } };
    const s = renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: bose }));
    expect(s).not.toMatch(/<img|<script|Grippe/);
    expect(renderToStaticMarkup(h(FragenAntwort, { rolle: "leitung", ergebnis: { status: "ok", abfrage: { id: "geheim", titel: "X" }, antwort: { personen: [{ name: "Anna" }] } } }))).not.toContain("Anna");
  });
  it("fragenAnfrage, fragenFrei, fragenAusfuehren, Formular und Karte", async () => {
    expect(fragenAnfrage("  Wer ist frei?  ")).toEqual({ frage: "Wer ist frei?" });
    for (const f of ["", "ab", "x".repeat(301), 5, null, undefined]) expect(fragenAnfrage(f), String(f)).toBeNull();
    expect(fragenFrei({ verfuegbar: true, katalog: [] })).toBe(true);
    for (const s of [null, {}, { verfuegbar: true }, { verfuegbar: false, katalog: [] }, { verfuegbar: "true", katalog: [] }]) expect(fragenFrei(s)).toBe(false);
    for (const [antwort, erwartet] of [[{ status: 400 }, FRAGEN_TEXTE.eingabe], [{ status: 429 }, FRAGEN_TEXTE.zuViele], [{ status: 500 }, FRAGEN_TEXTE.fehler], [{ status: 200 }, FRAGEN_TEXTE.fehler]])
      expect(await fragenAusfuehren({ frage: "abc" }, async () => antwort)).toEqual({ ergebnis: null, meldung: erwartet });
    expect(await fragenAusfuehren({ frage: "abc" }, async () => ({ status: 200, daten: { status: "ok" } }))).toEqual({ ergebnis: { status: "ok" }, meldung: "" });
    expect(await fragenAusfuehren({ frage: "abc" }, async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.fehler });
    const nie = vi.fn();
    expect(await fragenAusfuehren(null, nie)).toEqual({ ergebnis: null, meldung: FRAGEN_TEXTE.eingabe }); expect(nie).not.toHaveBeenCalled();
    const p = { rolle: "planer", katalog: [{ id: "a", beispiel: "Wer hat im November Urlaub?" }], frage: "", busy: false, meldung: "", ergebnis: null, onFrage() {}, onLos() {} };
    const m = renderToStaticMarkup(h(FragenFormular, p));
    for (const w of [FRAGEN_TEXTE.titel, FRAGEN_TEXTE.frage, FRAGEN_TEXTE.knopf, "Wer hat im November Urlaub?"]) expect(m, w).toContain(w);
    for (const rolle of ["mitarbeiter", "subplaner", "kunde", undefined]) expect(renderToStaticMarkup(h(FragenFormular, { ...p, rolle }))).toBe("");
    for (const rolle of ["leitung", "mitarbeiter"]) expect(renderToStaticMarkup(h(FragenKarte, { rolle, status: nichtsGezeigt })), rolle).toBe("");
    expect(lies("src/ansichten/intelligence/FragenAnDaten.jsx")).toMatch(/if \(FRAGEN_ROLLEN\.includes\(rolle\)\) status\(\)/);
  });
});

describe("Einhängepunkt und Quelltext", () => {
  it("in Prioritäten eingehängt, nur mit Person; die Dateien sprechen nicht von KI und rufen den Server nur über speicher.js", () => {
    const p = lies("src/ansichten/prioritaeten.jsx");
    expect(p).toMatch(/\{sitz\.person && <NachrichtenWerkstattKarte rolle=\{sitz\.person\.rolle\} einheiten=\{m\.einheiten\} dienstarten=\{m\.dienstarten\} \/>\}/);
    expect(p).toMatch(/\{sitz\.person && <FragenKarte rolle=\{sitz\.person\.rolle\} \/>\}/);
    for (const f of ["NachrichtenWerkstatt", "FragenAnDaten"]) {
      const q = lies(`src/ansichten/intelligence/${f}.jsx`).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, f).not.toMatch(/\bKI\b|Intelligence|console\.|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML|href=/);
    }
    for (const t of [WERKSTATT_TEXTE, FRAGEN_TEXTE]) for (const [k, w] of Object.entries(t)) expect(w, k).not.toMatch(/\bKI\b|künstlich|Intelligence|Sprachmodell/i);
    const sp = lies("src/speicher.js");
    for (const f of ["werkstattStatus", "werkstattLaden", "fragenStatus", "fragenLaden"]) expect(sp).toContain(`export async function ${f}`);
    for (const w of ['ruf("nachrichtenwerkstatt/status")', 'ruf("nachrichtenwerkstatt", {', 'ruf("fragendaten/status")', 'ruf("fragendaten", {']) expect(sp).toContain(w);
  });
  it("Herkunft: reine Funktion mit den vier Wortlauten; unbekannte Herkunft wird als „ki“ gekennzeichnet; manuell: kein Hinweis", () => {
    expect(herkunftKennzeichnung({ herkunft: "manuell" })).toEqual({ herkunft: "manuell", bearbeitet: false, text: null });
    expect(herkunftKennzeichnung({ herkunft: "manuell", bearbeitet: true }).text).toBeNull();
    expect(herkunftKennzeichnung({ herkunft: "systemgestuetzt" }).text).toBe("Systemgestützt erstellt");
    expect(herkunftKennzeichnung({ herkunft: "ki" }).text).toBe("KI-unterstützt erstellt");
    expect(herkunftKennzeichnung({ herkunft: "ki", bearbeitet: true }).text).toBe("KI-unterstützt und manuell bearbeitet");
    for (const w of [undefined, null, "x", 5, {}]) expect(herkunftKennzeichnung(w === undefined ? undefined : { herkunft: w }).herkunft, String(w)).toBe("ki");
    expect(herkunftAusAntwort({ modell: { status: "fertig", kennzeichnung: { kiGestuetzt: true } } })).toBe("ki");
    for (const a of [null, {}, { modell: { status: "nicht_verfuegbar" } }, { modell: { status: "fertig" } }, { modell: { status: "fertig", kennzeichnung: { kiGestuetzt: false } } }]) expect(herkunftAusAntwort(a)).toBe("systemgestuetzt");
  });
});
