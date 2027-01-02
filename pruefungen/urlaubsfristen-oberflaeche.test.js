import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UrlaubsfristenKarte, UrlaubsfristenUebersicht, EigenerUrlaub, ereignisAus, uebergangenGrund } from "../src/ansichten/urlaubsfristen.jsx";
import { EREIGNIS_FORMEN } from "../server/lib/urlaubsfristen.mjs";

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-15T10:00:00Z")); });
afterAll(() => vi.useRealTimers());

const person = () => ({ id: "x", vorname: "Test", nachname: "Person", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", urlaubsanspruch: 30 });
const ereignis = (id, typ, mehr) => ({ id, typ, am: "2026-10-01T08:00:00.000Z", von: { personId: "l", name: "Leitung Test", rolle: "leitung" }, ...mehr });
const hinweis = ereignis("h1", "hinweis", { kanal: "aushaendigung", aufforderung: true, belehrung: true, text: "Hinweistext zum Resturlaub",
  posten: [{ jahr: 2026, art: "unbestimmt", tage: 30, fristEnde: "2026-12-31" }] });
const au = ereignis("a1", "arbeitsunfaehigkeit", { vonTag: "2026-03-02", bisTag: "2026-03-06", nachweis: true, langandauernd: false });
function betrieb(ereignisse = [], ein = { ab: 2026 }) {
  return { personen: [person()], abwesenheiten: [], einheiten: [], dienstarten: [], einstellungen: ein ? { urlaubsfristen: ein } : {},
    urlaubskonten: { x: { ereignisse } } };
}
const sitz = (rolle, m, mehr = {}) => ({ person: { ...person(), id: rolle === "mitarbeiter" ? "x" : "l", rolle, ...mehr }, mandant: m });
const karte = (rolle, m) => renderToStaticMarkup(createElement(UrlaubsfristenKarte, { sitz: sitz(rolle, m), m, p: m.personen[0], akt: {} }));
const eigen = (rolle, m) => renderToStaticMarkup(createElement(EigenerUrlaub, { sitz: sitz(rolle, m), akt: {} }));
const uebersicht = (rolle, m) => renderToStaticMarkup(createElement(UrlaubsfristenUebersicht,
  { sitz: sitz(rolle, m), m, personen: m.personen, akt: {}, oeffnePerson: () => {} }));

describe("Resturlaub und Fristen: Oberfläche", () => {
  it("Karte nur für Leitung und Planung; ohne Einstellung nichts", () => {
    for (const rolle of ["mitarbeiter", "subplaner", "betriebsrat"]) expect(karte(rolle, betrieb())).toBe("");
    expect(karte("leitung", betrieb([], null))).toBe("");
    const html = karte("leitung", betrieb());
    expect(html).toContain("kein vollständiger Nachweis");
    expect(html).toContain("Nichts verfällt automatisch");
    expect(html).toContain("Mögliche Verfallsfrist 31.12.2026");
    expect(html).toContain("zur Prüfung");
    expect(html).toContain("Hinweis erstellen");
  });
  it("Leitung erfasst, Planung nicht; Planung sieht keine Arbeitsunfähigkeit; ohne belegte Voraussetzungen nirgends ein Verfall-Knopf", () => {
    const m = betrieb([au, hinweis]);
    const l = karte("leitung", m), p = karte("planer", m);
    expect(l).toContain("Eintrag erfassen");
    expect(l).toContain("mit Nachweis");
    expect(l).toContain("Stornieren");
    expect(p).not.toContain("Eintrag erfassen");
    expect(p).not.toContain("mit Nachweis");
    expect(p).not.toContain("Stornieren");
    expect(p).toContain("Zustellung dokumentieren");
    for (const html of [l, p]) expect(html).not.toMatch(/<option[^>]*value="verfall"|Verfall feststellen/);
  });
  it("Verfall feststellen: Knopf nur für die Leitung und nur bei „Frist abgelaufen, Hinweis und Kenntnisnahme dokumentiert“; nie im Erfassungsformular, nie bei Planung und Beschäftigten", () => {
    vi.setSystemTime(new Date("2027-01-10T10:00:00Z"));
    try {
      const aufteilung = ereignis("a2", "aufteilung", { jahr: 2026, tage: { mindest: 20, vertrag: 10 } });
      const h = ereignis("h2", "hinweis", { kanal: "mitteilung", aufforderung: true, belehrung: true, text: "Hinweistext",
        posten: [{ jahr: 2026, art: null, tage: 20, fristEnde: "2026-12-31" }], am: "2026-09-01T08:00:00.000Z" });
      const k = ereignis("k2", "kenntnisnahme", { hinweisId: "h2", weg: "app", datum: "2026-09-02", am: "2026-09-02T08:00:00.000Z" });
      const mit = (liste) => { const m = betrieb(liste, { ab: 2026, tilgung: "fruehesteFrist", hinweisVorlaufTage: 92, regeln: {} });
        m.personen[0].arbeitszeitverteilung = [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }]; return m; };
      const voll = mit([aufteilung, h, k]);
      const l = karte("leitung", voll);
      expect(l).toContain("Verfall feststellen");
      expect(l).not.toMatch(/<option[^>]*value="verfall"/);
      expect(karte("planer", voll)).not.toContain("Verfall feststellen");
      expect(eigen("mitarbeiter", voll)).not.toContain("Verfall feststellen");
      /* ohne Kenntnisnahme (Hinweis allein genügt nicht) und ohne Hinweis: kein Knopf */
      expect(karte("leitung", mit([aufteilung, h]))).not.toContain("Verfall feststellen");
      expect(karte("leitung", mit([aufteilung]))).not.toContain("Verfall feststellen");
    } finally { vi.setSystemTime(new Date("2026-11-15T10:00:00Z")); }
  });
  it("Hinweis und Kenntnisnahme liegen vor, die Rechtzeitigkeit ist aber nicht prüfbar (keine Arbeitstage hinterlegt): die Leitung sieht den Grund, nicht nur die nächste Frist", () => {
    vi.setSystemTime(new Date("2027-01-10T10:00:00Z"));
    try {
      const aufteilung = ereignis("a2", "aufteilung", { jahr: 2026, tage: { mindest: 20, vertrag: 10 } });
      const h = ereignis("h2", "hinweis", { kanal: "mitteilung", aufforderung: true, belehrung: true, text: "Hinweistext",
        posten: [{ jahr: 2026, art: null, tage: 20, fristEnde: "2026-12-31" }], am: "2026-09-01T08:00:00.000Z" });
      const k = ereignis("k2", "kenntnisnahme", { hinweisId: "h2", weg: "app", datum: "2026-09-02", am: "2026-09-02T08:00:00.000Z" });
      const m = betrieb([aufteilung, h, k], { ab: 2026, tilgung: "fruehesteFrist", hinweisVorlaufTage: 92, regeln: {} });
      const l = karte("leitung", m);
      expect(l).not.toContain("Verfall feststellen");
      expect(l).toContain("Frist 31.12.2026 hat nicht gezählt");
      expect(l).toContain("Arbeitstage je Woche unbekannt");
      expect(karte("planer", m)).toContain("Arbeitstage je Woche unbekannt");
      const mit = betrieb([aufteilung, h, k], { ab: 2026, tilgung: "fruehesteFrist", hinweisVorlaufTage: 92, regeln: {} });
      mit.personen[0].arbeitszeitverteilung = [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }];
      expect(karte("leitung", mit)).not.toContain("hat nicht gezählt");
      expect(karte("leitung", mit)).toContain("Verfall feststellen");
      expect(uebergangenGrund({ kette: [{ ergebnis: "uebertragen", frist: "2026-12-31", gruende: ["Kein Hinweis dokumentiert."] }] })).toBeNull();
      expect(uebergangenGrund({ kette: [{ ergebnis: "uebertragen", frist: "2026-12-31", gruende: ["Arbeitsunfähig zur Frist; sie endete am 01.02.2027."] }] }, false)).toBeNull();
      expect(uebergangenGrund(null)).toBeNull();
    } finally { vi.setSystemTime(new Date("2026-11-15T10:00:00Z")); }
  });
  it("Planung: Konto liegt bei der Leitung — neutraler Vermerk, keine Zahlen, keine Fristen, kein Grund", () => {
    const m = { ...betrieb(), urlaubskonten: { x: { beiLeitung: true } } };
    expect(karte("planer", m)).toContain("Urlaubskonto liegt bei der Leitung");
    for (const html of [karte("planer", m), uebersicht("planer", m)]) {
      expect(html).not.toMatch(/\d+(,\d+)? Tage|mögliche Frist|keine Frist|Arbeitsunf|Krank|Hinweis erstellen|zur Prüfung/);
    }
  });
  it("Eigener Urlaub: Hinweis lesen und zur Kenntnis nehmen; Betriebsrat und Schichtverantwortung nichts", () => {
    const html = eigen("mitarbeiter", betrieb([hinweis]));
    expect(html).toContain("Hinweistext zum Resturlaub");
    expect(html).toContain(">Zur Kenntnis genommen</button>");
    expect(html).toContain("31.12.2026");
    const danach = eigen("mitarbeiter", betrieb([hinweis, ereignis("k1", "kenntnisnahme", { hinweisId: "h1", weg: "app" })]));
    expect(danach).not.toContain(">Zur Kenntnis genommen</button>");
    expect(danach).toContain("Zur Kenntnis genommen am");
    expect(eigen("betriebsrat", betrieb([hinweis]))).toBe("");
    expect(eigen("subplaner", betrieb([hinweis]))).toBe("");
    expect(eigen("mitarbeiter", betrieb([], null))).toBe("");
  });
  it("Übersicht: Einschalten nur durch die Leitung, Jahresstand erst ab dem Folgejahr", () => {
    expect(uebersicht("leitung", betrieb([], null))).toContain("Fristenkonto einschalten");
    expect(uebersicht("planer", betrieb([], null))).toBe("");
    expect(uebersicht("planer", betrieb())).not.toContain("festhalten");
    expect(uebersicht("planer", betrieb([], { ab: 2025 }))).toContain("Stand zum 31.12.2025 festhalten");
    expect(uebersicht("planer", betrieb())).not.toContain("Fristenkonto einschalten");
    expect(uebersicht("subplaner", betrieb())).toBe("");
  });
  it("Formularstände ergeben gültige Ereignisse", () => {
    const f = { jahr: "2026", art: "mindest", tage: "2,5", grund: " Grund ", text: "Begründung", uGrund: "betrieblich", vonTag: "2026-02-01", bisTag: "",
      nachweis: true, langandauernd: false, mindest: "20", zusatz: "", tarif: "10", vertrag: "" };
    for (const typ of ["aufteilung", "uebernahme", "korrektur", "uebertragungsgrund", "arbeitsunfaehigkeit", "pruefvermerk"]) {
      const e = ereignisAus({ ...f, typ });
      expect(EREIGNIS_FORMEN[typ](e), typ).toBeNull();
    }
    expect(ereignisAus({ ...f, typ: "aufteilung" }).tage).toEqual({ mindest: 20, tarif: 10 });
    expect(ereignisAus({ ...f, typ: "korrektur" }).tage).toBe(2.5);
    expect(ereignisAus({ ...f, typ: "verfall" })).toBeNull();
  });
});

describe("Verlauf der Anrechnung behauptet keine frühere Rechnung", () => {
  it("nennt die heute für alle Zeiträume wirksame Reihenfolge und kennzeichnet die Umstellung", () => {
    const html = uebersicht("leitung", betrieb([], { ab: 2026, tilgung: "mehrurlaubZuerst", verlauf: [{ am: "2026-02-01T08:00:00.000Z", rolle: "leitung", vorher: null }] }));
    expect(html).toContain("Heute wird alles ab 2026 so gerechnet, auch zurückliegende Zeiträume: gesetzlicher Urlaub zuerst.");
    expect(html).toContain("eingestellt: Mehrurlaub zuerst ohne Grundlage — Umstellung: wird nicht mehr so gerechnet");
    expect(html).not.toContain("eingestellt: gesetzlicher Urlaub zuerst");
  });
});

describe("S2-27: Hinweis zu abweichenden Mehrurlaubsregeln", () => {
  it("weist im Einstellungsformular auf unveränderte Übernahme von tarif/vertrag hin und zeigt hinterlegte Regeln lesend", () => {
    const ohne = uebersicht("leitung", betrieb([], null));
    expect(ohne).toContain("Abweichende Mehrurlaubsregeln");
    expect(ohne).toContain('role="note"');
    expect(ohne).toContain("tarif/vertrag");
    expect(ohne).toContain("unverändert übernommen");
    expect(ohne).toContain("noch nicht über dieses Formular gepflegt");
    const mit = uebersicht("leitung", betrieb([], {
      ab: 2026,
      regeln: { tarif: { verfallMonate: 3, mitwirkung: true, fundstelle: "TV § 12" } },
    }));
    expect(mit).toContain("tariflicher Mehrurlaub (tarif: 3 Monate, Fundstelle: TV § 12)");
    expect(uebersicht("planer", betrieb([], { ab: 2026 }))).not.toContain("Abweichende Mehrurlaubsregeln");
  });
});
