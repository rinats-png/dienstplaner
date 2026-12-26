/* WP-I20 Rest: Oberfläche des Ausfall-Vorschlags (F3) — Karte, Einhängepunkt, Texte. Darstellend geprüft (kein Browser). */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AusfallVorschlag, AusfallKarte, AusfallFormular, AUSFALL_TEXTE, AUSFALL_ROLLEN, ausfallAnfrage, ausfallFrei, ausfallAusfuehren } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { ausfallVorschlag, F3_TEXT } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const nichtsGezeigt = () => new Promise(() => {});

const ANTWORT = { funktion: "F3", quelle: "berechnet", zusammenfassung: { verfuegbar: false, text: F3_TEXT }, ergebnisse: [{
  personId: "x1", datum: "2026-11-04", hinweis: "Vorschlag, noch keine Änderung", name: "Xaver Ausfall", status: "ok",
  dienst: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" },
  direkt: [{ personId: "k1", name: "Karla Direkt", punkte: 8, ruheIstMin: null }],
  nahe: [{ personId: "k2", name: "Kurt Nahe", punkte: -8, hinderung: "ruhezeitGesetz", spielraumMin: 180, ruheIstMin: 480 }] }] };

describe("AusfallVorschlag (Anzeige der Serverantwort)", () => {
  it("nur Leitung und Planung; jede andere Rolle und jede Nicht-Antwort bekommt nichts (kein Platzhalter)", () => {
    expect(AUSFALL_ROLLEN).toEqual(["leitung", "planer"]);
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "betreiber", "kunde", "", undefined, null])
      expect(renderToStaticMarkup(h(AusfallVorschlag, { rolle, ergebnis: ANTWORT })), String(rolle)).toBe("");
    for (const ergebnis of [null, undefined, {}, { ergebnisse: "x" }, "x", 5]) expect(renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis }))).toBe("");
  });
  it("zeigt Tag, Person, Dienst, direkte Kandidaten und die mit Hindernis; Hinweis, dass nichts geändert wird", () => {
    const m = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "planer", ergebnis: ANTWORT }));
    for (const w of ["04.11.2026", "Xaver Ausfall", "06:00–14:00", "Karla Direkt", "Kurt Nahe", AUSFALL_TEXTE.ruhezeit, "es fehlen 180 Min.", AUSFALL_TEXTE.hinweis, F3_TEXT, AUSFALL_TEXTE.direkt, AUSFALL_TEXTE.nahe])
      expect(m, w).toContain(w.replace(/'/g, "&#x27;"));
  });
  it("Status ohne Kandidaten wird in Worten gesagt; unbekannte Hinderung nennt keine Kennung", () => {
    for (const [status, text] of [["unbekannt", AUSFALL_TEXTE.unbekannt], ["kein_dienst", AUSFALL_TEXTE.kein_dienst], ["nicht_rechenbar", AUSFALL_TEXTE.nicht_rechenbar], ["gibtsnicht", AUSFALL_TEXTE.fehler]]) {
      const m = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: { ergebnisse: [{ personId: "x", datum: "2026-11-04", name: null, status, direkt: [], nahe: [] }] } }));
      expect(m, status).toContain(text);
      expect(m).not.toContain("gibtsnicht");
    }
    const e = structuredClone(ANTWORT); e.ergebnisse[0].nahe[0].hinderung = "geheimeRegelKennung";
    const m = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: e }));
    expect(m).toContain(AUSFALL_TEXTE.regel);
    expect(m).not.toContain("geheimeRegelKennung");
  });
  it("Schadtext wird nur als Text dargestellt; Felder außerhalb der Anzeige (Grund, Art, Kennungen) erscheinen nie", () => {
    const e = structuredClone(ANTWORT);
    e.ergebnisse[0].direkt[0].name = "<img src=x onerror=alert(1)>";
    e.ergebnisse[0].direkt[0].grund = "Grippe"; e.ergebnisse[0].direkt[0].art = "krank"; e.ergebnisse[0].grund = "Diagnose";
    const m = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: e }));
    expect(m).not.toContain("<img");
    expect(m).not.toMatch(/Grippe|Diagnose|krank|k1|k2|x1/);
  });
  it("mit der echten Ausgabe des Kerns: kein Kandidat mit Abwesenheit oder offenem Fall im Markup", async () => {
    const b = bestand((await import("./intelligence-gateway-fixture.mjs")).betrieb());
    const erg = await ausfallVorschlag({ ausgeschlossenAm: offenePersonenAm, sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: "2026-11-02", ladeBestand: async () => b, schalter: AN, funktionenFreigegeben: ["F3"] });
    const m = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: erg }));
    expect(m).toContain("04.11.2026");
    expect(m).not.toMatch(/\bKI\b|krank|Urlaub|Abwesen/i);
  });
});

describe("ausfallAnfrage", () => {
  it("baut nur wohlgeformte Anfragen; nie ein weiteres Feld", () => {
    expect(ausfallAnfrage("x1", "2026-11-04", "")).toEqual({ ausfaelle: [{ personId: "x1", von: "2026-11-04" }] });
    expect(ausfallAnfrage("x1", "2026-11-04", "2026-11-04")).toEqual({ ausfaelle: [{ personId: "x1", von: "2026-11-04" }] });
    expect(ausfallAnfrage("x1", "2026-11-04", "2026-11-06")).toEqual({ ausfaelle: [{ personId: "x1", von: "2026-11-04", bis: "2026-11-06" }] });
    for (const a of [["", "2026-11-04", ""], ["x1", "", ""], ["x1", "04.11.2026", ""], ["x1", "2026-11-04", "x"], ["x1", "2026-11-04", "2026-11-01"], [5, "2026-11-04", ""], [null, null, null]])
      expect(ausfallAnfrage(...a), JSON.stringify(a)).toBeNull();
  });
});

describe("AusfallKarte und Einhängepunkt", () => {
  it("vor der Antwort des Servers wird nichts gezeigt (auch kein Platzhalter, kein Wort KI), für jede Rolle", () => {
    for (const rolle of ["mitarbeiter", "leitung", "planer", "betriebsrat", "kunde", "subplaner"])
      expect(renderToStaticMarkup(h(AusfallKarte, { rolle, personen: [], status: nichtsGezeigt })), rolle).toBe("");
  });
  it("andere Rollen fragen den Server nicht einmal (Status wird nicht gerufen)", () => {
    const status = vi.fn(nichtsGezeigt);
    // renderToStaticMarkup führt keine Effekte aus: der Aufruf-Pfad wird über den Quelltext gesichert, die Darstellung bleibt leer
    expect(renderToStaticMarkup(h(AusfallKarte, { rolle: "mitarbeiter", personen: [], status }))).toBe("");
    expect(lies("src/ansichten/intelligence/AusfallVorschlag.jsx")).toMatch(/if \(AUSFALL_ROLLEN\.includes\(rolle\)\) status\(\)/);
  });
  it("nur ein ausdrückliches „ja“ des Servers zeigt die Karte", () => {
    for (const s of [{ verfuegbar: true }]) expect(ausfallFrei(s)).toBe(true);
    for (const s of [null, undefined, {}, { verfuegbar: false }, { verfuegbar: "true" }, { verfuegbar: 1 }, "ja", true, []]) expect(ausfallFrei(s), JSON.stringify(s)).toBe(false);
  });
  it("das Formular (nach „ja“): Auswahl der Personen aus der Sicht, Beschriftungen, Knopf; für andere Rollen leer", () => {
    const personen = [{ id: "b", vorname: "Bea", nachname: "Zander" }, { id: "a", vorname: "Anna", nachname: "Adler" }, { id: 7, vorname: "", nachname: "" }, null, {}];
    const p = { rolle: "leitung", personen, personId: "", von: "2026-11-04", bis: "", busy: false, meldung: "", ergebnis: null, onPerson() {}, onVon() {}, onBis() {}, onLos() {} };
    const m = renderToStaticMarkup(h(AusfallFormular, p));
    expect(m.indexOf("Anna Adler")).toBeGreaterThan(-1);
    expect(m.indexOf("Anna Adler")).toBeLessThan(m.indexOf("Bea Zander"));
    for (const w of [AUSFALL_TEXTE.titel, AUSFALL_TEXTE.person, AUSFALL_TEXTE.von, AUSFALL_TEXTE.knopf, 'type="date"']) expect(m, w).toContain(w);
    expect(renderToStaticMarkup(h(AusfallFormular, { ...p, busy: true }))).toContain("disabled");
    expect(renderToStaticMarkup(h(AusfallFormular, { ...p, meldung: AUSFALL_TEXTE.fehler }))).toContain(AUSFALL_TEXTE.fehler);
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat", "kunde", undefined]) expect(renderToStaticMarkup(h(AusfallFormular, { ...p, rolle }))).toBe("");
    expect(renderToStaticMarkup(h(AusfallFormular, { ...p, personen: "x" }))).toContain(AUSFALL_TEXTE.knopf);
  });
  it("Abfrage: 200 mit Liste zeigt sie; 400, 429, 500, kaputte Antwort und Ausnahme sagen es in Worten; ohne Anfrage wird nicht gerufen", async () => {
    const A = { ausfaelle: [{ personId: "x1", von: "2026-11-04" }] };
    const ok = vi.fn(async () => ({ status: 200, daten: ANTWORT }));
    expect(await ausfallAusfuehren(A, ok)).toEqual({ ergebnis: ANTWORT, meldung: "" });
    expect(ok).toHaveBeenCalledWith(A);
    for (const [antwort, erwartet] of [[{ status: 400 }, AUSFALL_TEXTE.eingabe], [{ status: 429 }, AUSFALL_TEXTE.zuViele], [{ status: 500 }, AUSFALL_TEXTE.fehler],
      [{ status: 404 }, AUSFALL_TEXTE.fehler], [{ status: 200, daten: { ergebnisse: "x" } }, AUSFALL_TEXTE.fehler], [{ status: 200 }, AUSFALL_TEXTE.fehler], [undefined, AUSFALL_TEXTE.fehler]])
      expect(await ausfallAusfuehren(A, async () => antwort), JSON.stringify(antwort)).toEqual({ ergebnis: null, meldung: erwartet });
    expect(await ausfallAusfuehren(A, async () => { throw new Error("Netz"); })).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.fehler });
    const nie = vi.fn();
    expect(await ausfallAusfuehren(null, nie)).toEqual({ ergebnis: null, meldung: AUSFALL_TEXTE.eingabe });
    expect(nie).not.toHaveBeenCalled();
    expect(new Set(["eingabe", "zuViele", "fehler"].map((k) => AUSFALL_TEXTE[k])).size).toBe(3);
  });
  it("in Prioritäten eingehängt, nur mit Person; die Datei spricht nicht von KI und ruft den Server nur über speicher.js", () => {
    expect(lies("src/ansichten/prioritaeten.jsx")).toMatch(/\{sitz\.person && <AusfallKarte rolle=\{sitz\.person\.rolle\} personen=\{m\.personen\} \/>\}/);
    const q = lies("src/ansichten/intelligence/AusfallVorschlag.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/\bKI\b|Intelligence|console\.|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML/);
    for (const [k, w] of Object.entries(AUSFALL_TEXTE)) expect(w, k).not.toMatch(/\bKI\b|künstlich|Intelligence|Sprachmodell/i);
    const sp = lies("src/speicher.js");
    for (const f of ["ausfallStatus", "ausfallLaden"]) expect(sp).toContain(`export async function ${f}`);
    expect(sp).toContain('ruf("ausfallvorschlag/status")');
    expect(sp).toContain('ruf("ausfallvorschlag", {');
  });
});

describe("AusfallVorschlag: Lösungswege und nicht lösbar", () => {
  const mit = (x) => { const e = structuredClone(ANTWORT); Object.assign(e.ergebnisse[0], { direkt: [] }, x); return renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: e })); };
  const schritt = (personId, name, kurz) => ({ personId, name, uebernimmt: { id: kurz, kurz, beginn: kurz === "F" ? "06:00" : "14:00", ende: kurz === "F" ? "14:00" : "22:00" }, ruheIstMin: null });
  it("zeigt die Tauschkette in Worten, ohne Kennungen", () => {
    const m = mit({ wege: [{ weg: "tauschkette", schritte: [schritt("a1", "Anna Tausch", "F"), schritt("b1", "Bert Spaet", "S")] }], abweichung: null });
    expect(m).toContain(AUSFALL_TEXTE.wege);
    expect(m).toContain("Anna Tausch übernimmt F 06:00–14:00, danach Bert Spaet übernimmt S 14:00–22:00");
    expect(m).not.toMatch(/a1|b1/);
  });
  it("nicht lösbar: Satz mit Ruheregel und Minuten; unbekannte Regel und unbekannte Aussage bleiben stumm", () => {
    const m = mit({ wege: [], abweichung: { aussage: "nicht_loesbar_ohne_regelabweichung", regel: "ruhezeitGesetz", spielraumMin: 180 } });
    expect(m).toContain(AUSFALL_TEXTE.nichtLoesbar);
    expect(m).toContain(`${AUSFALL_TEXTE.betroffen}: ${AUSFALL_TEXTE.ruhezeit} (es fehlen 180 Min.)`);
    const fremd = mit({ abweichung: { aussage: "nicht_loesbar_ohne_regelabweichung", regel: "geheimeRegelKennung", spielraumMin: null } });
    expect(fremd).toContain(AUSFALL_TEXTE.nichtLoesbar);
    expect(fremd).not.toContain("geheimeRegelKennung");
    expect(mit({ abweichung: { aussage: "etwas-anderes" } })).not.toContain(AUSFALL_TEXTE.nichtLoesbar);
  });
  it("ohne Wege und ohne Aussage (ältere Antwort) bleibt die Karte wie bisher", () => {
    expect(mit({})).not.toContain(AUSFALL_TEXTE.wege);
  });
});

describe("Mehrere Ausfälle in einer Anfrage (Grippewelle)", () => {
  it("ausfallAnfrage: weitere Personen für denselben Zeitraum, ohne Wiederholung; schlechte Kennungen sind keine Anfrage", () => {
    expect(ausfallAnfrage("x1", "2026-11-04", "2026-11-08", ["x2", "x3", "x1", "x2"])).toEqual({ ausfaelle: [
      { personId: "x1", von: "2026-11-04", bis: "2026-11-08" }, { personId: "x2", von: "2026-11-04", bis: "2026-11-08" }, { personId: "x3", von: "2026-11-04", bis: "2026-11-08" }] });
    expect(ausfallAnfrage("x1", "2026-11-04", "", ["x2"])).toEqual({ ausfaelle: [{ personId: "x1", von: "2026-11-04" }, { personId: "x2", von: "2026-11-04" }] });
    expect(ausfallAnfrage("x1", "2026-11-04", "", undefined)).toEqual({ ausfaelle: [{ personId: "x1", von: "2026-11-04" }] });
    for (const w of [[""], [5], [null], ["x2", {}]]) expect(ausfallAnfrage("x1", "2026-11-04", "", w), JSON.stringify(w)).toBeNull();
    expect(ausfallAnfrage("", "2026-11-04", "", ["x2"])).toBeNull();
  });
  it("Formular: die Auswahl weiterer Personen erscheint nur mit onWeitere, zeigt die Gewählten mit „Entfernen“ und bietet Gewählte nicht noch einmal an", () => {
    const personen = [{ id: "a", vorname: "Anna", nachname: "Adler" }, { id: "b", vorname: "Bea", nachname: "Zander" }, { id: "c", vorname: "Cem", nachname: "Yilmaz" }];
    const p = { rolle: "leitung", personen, personId: "a", von: "2026-11-04", bis: "", busy: false, meldung: "", ergebnis: null, onPerson() {}, onVon() {}, onBis() {}, onLos() {} };
    expect(renderToStaticMarkup(h(AusfallFormular, p))).not.toContain(AUSFALL_TEXTE.weitere);
    const m = renderToStaticMarkup(h(AusfallFormular, { ...p, weitere: ["b"], onWeitere() {} }));
    expect(m).toContain(AUSFALL_TEXTE.weitere);
    expect(m).toContain(AUSFALL_TEXTE.entfernen);
    const auswahl = m.slice(m.indexOf(AUSFALL_TEXTE.weitereWahl));
    expect(auswahl).toContain("Cem Yilmaz");
    expect(auswahl.slice(0, auswahl.indexOf("</select>"))).not.toMatch(/Bea Zander|Anna Adler/);
  });
  it("Anzeige: Vormerkung und Hinweis erscheinen nur bei mehreren Ausfällen; ein einzelner Ausfall bleibt wie zuvor", () => {
    const einzel = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: ANTWORT }));
    expect(einzel).not.toContain(AUSFALL_TEXTE.vorgemerkt);
    expect(einzel).not.toContain(AUSFALL_TEXTE.stapelHinweis);
    const e = structuredClone(ANTWORT); e.ergebnisse[0].direkt[0].vorgemerkt = true;
    const mehr = renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: e }));
    expect(mehr).toContain(AUSFALL_TEXTE.vorgemerkt);
    expect(mehr).toContain(AUSFALL_TEXTE.stapelHinweis);
    const w = structuredClone(ANTWORT); Object.assign(w.ergebnisse[0], { direkt: [], wege: [{ weg: "tauschkette", vorgemerkt: true, schritte: [{ personId: "a1", name: "Anna Tausch", uebernimmt: { id: "F", kurz: "F", beginn: "06:00", ende: "14:00" } }] }] });
    expect(renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: w }))).toContain(`Tausch (${AUSFALL_TEXTE.vorgemerkt})`);
  });
  it("die Grenzen im Text stimmen mit dem Kern überein", async () => {
    const { AUSFALL_GRENZEN } = await import("../server/lib/intelligence/funktionen/ausfallvorschlag.mjs");
    expect(AUSFALL_TEXTE.eingabe).toContain(`höchstens ${AUSFALL_GRENZEN.tageJeAusfall} Tage`);
    expect(AUSFALL_TEXTE.eingabe).toContain(`höchstens ${AUSFALL_GRENZEN.tageGesamt} Personentage`);
  });
});
