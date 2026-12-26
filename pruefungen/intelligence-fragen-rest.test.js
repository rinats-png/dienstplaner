/* ==========================================================================
   INTELLIGENCE — F6 FRAGEN AN DATEN, REST (WP-I31): Abfrage „Ablaufende Qualifikationsnachweise“, Zuordnung durch das Modell (zweiter Schritt)

   Geprüft über die echte Funktion frageAnDaten. Feste Uhr (Parameter `heute`), keine Zufallswerte.
   Zweiter Schritt: nur auf ausdrücklichen Wunsch (`modellZuordnung: true`), nur mit Gateway (Attrappe), nur eine Kennung aus dem Katalog der Rolle,
   nie bei Gesundheits-, Namens- oder Kontaktangaben in der Frage; die Parameter liest weiter nur der Kern.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { frageAnDaten, FRAGEN_KATALOG, abfrageZuordnen } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { betrieb, bestand, S, fold } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true };
const daten = () => {
  const b = betrieb();
  b.qualifikationen = [...b.qualifikationen, { id: "eh", name: "Ersthelfer", gueltigMonate: 24 }, { id: "imp", name: "Hepatitis-B-Impfung", gueltigMonate: 36 },
    { id: "bs", name: "Brandschutzhelfer", gueltigMonate: 36 }];
  b.personen = b.personen.map((p) => {
    if (p.id === "a1") return { ...p, qualifikationen: [...p.qualifikationen, "eh", "imp"], qualNachweise: [...(p.qualNachweise || []), { qualId: "eh", ablauf: "2026-12-15" }, { qualId: "imp", ablauf: "2026-11-20" }] };
    if (p.id === "a2") return { ...p, qualifikationen: [...p.qualifikationen, "eh", "bs"], qualNachweise: [{ qualId: "eh", ablauf: "2026-10-01" }, { qualId: "bs", ablauf: "2027-06-01" }] };
    if (p.id === "a3") return { ...p, qualifikationen: ["eh"], qualNachweise: [{ qualId: "eh", ablauf: "2027-06-01" }] };
    return p;
  });
  return b;
};
const ruf = (frage, o = {}) => frageAnDaten({ sitzung: S.leitung, frage, heute: HEUTE, ladeBestand: async () => bestand(daten()), schalter: AN, funktionenFreigegeben: ["F6"],
  ausgeschlossenAm: offenePersonenAm, ...o });
const fehlerCode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const spion = (...antworten) => { let i = 0; return { ausfuehren: vi.fn(async () => antworten[Math.min(i++, antworten.length - 1)]) }; };
const wahl = (text) => ({ status: "fertig", ergebnis: { text }, kennzeichnung: KENN });

describe("Abfrage qualifikation_ablauf", () => {
  const F = "Welche Nachweise laufen bald ab?";
  it("Katalog und Zuordnung: Fragen nach Ablauf und Verfall treffen die Abfrage, andere nicht", () => {
    expect(FRAGEN_KATALOG.find((a) => a.id === "qualifikation_ablauf")).toMatchObject({ rollen: ["leitung", "planer"] });
    for (const f of [F, "Welche Qualifikationen sind abgelaufen?", "Wann läuft der Ersthelfer ab?", "Nachweise auffrischen"]) expect(abfrageZuordnen(f), f).toBe("qualifikation_ablauf");
    for (const f of ["Wer ist am Montag frei?", "Wer hat Urlaub?", "Wie ist die Besetzung?"]) expect(abfrageZuordnen(f), f).not.toBe("qualifikation_ablauf");
  });
  it("genaue Ausgabe: laufende (60 Tage) und abgelaufene Nachweise, sortiert; gültige, ohne Datum und Gesundheitsbezug fehlen", async () => {
    const r = await ruf(F);
    expect(r).toMatchObject({ status: "ok", abfrage: { id: "qualifikation_ablauf" }, geltung: "betrieb" });
    expect(r.antwort).toEqual({ stichtag: HEUTE, gekuerzt: false, eintraege: [
      { personId: "a2", name: "Jörg Müller-Lüdenscheidt", qualifikationId: "eh", qualifikation: "Ersthelfer", ablauf: "2026-10-01", stand: "abgelaufen", tage: -32 },
      { personId: "a1", name: "Anna Weberknecht", qualifikationId: "eh", qualifikation: "Ersthelfer", ablauf: "2026-12-15", stand: "laeuft_ab", tage: 43 },
    ] });
    const s = fold(JSON.stringify(r));
    for (const v of ["impf", "hepatit", "masern", "brandschutz", "zoe"]) expect(s, v).not.toContain(v);
    expect(r.quellen).toEqual([{ rechnung: "nachweise", datum: HEUTE }]);
  });
  it("nur leitung und planer; Beschäftigte und Schichtverantwortung sind schon durch die Positivliste ausgeschlossen (KI_ROLLE)", async () => {
    expect((await ruf(F, { sitzung: S.planer })).status).toBe("ok");
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(await fehlerCode(ruf(F, { sitzung: S[rolle] })), rolle).toBe("KI_ROLLE");
  });
  it("Qualifikationen ohne Gültigkeit oder nurStatus erscheinen nie; ohne Treffer: leere Liste", async () => {
    const b = daten(); b.personen = b.personen.map((p) => ({ ...p, qualNachweise: [] }));
    const r = await ruf(F, { ladeBestand: async () => bestand(b) });
    expect(r.antwort.eintraege).toEqual([]);
  });
  it("Gesundheitsfragen bleiben abgelehnt, auch wenn „Nachweis“ vorkommt", async () => {
    expect((await ruf("Welche Impfnachweise und Atteste laufen ab, wer ist krank?")).status).toBe("abgelehnt");
  });
});

describe("Zuordnung durch das Modell (zweiter Schritt)", () => {
  const OFFEN = "Wie wird das Wetter morgen?";                      // keine Regel trifft
  const ZU = { modellZuordnung: true };
  it("Vorgabe: ohne `modellZuordnung` wird das Gateway für eine Frage ohne Regeltreffer NIE gerufen", async () => {
    const g = spion(wahl("urlaub_uebersicht"));
    expect((await ruf(OFFEN, { gateway: g })).status).toBe("keine_passende_abfrage");
    expect(g.ausfuehren).not.toHaveBeenCalled();
  });
  it("ohne Gateway bleibt es bei „keine passende Abfrage“, auch mit dem Wunsch", async () => {
    expect((await ruf(OFFEN, ZU)).status).toBe("keine_passende_abfrage");
  });
  it("Aufruf: Frage und Kennungen des Katalogs der Rolle, sonst nichts; das Modell wählt eine Kennung, der Kern rechnet", async () => {
    const g = spion(wahl("urlaub_uebersicht"), { status: "rueckfall" });
    const r = await ruf("Verreist im November?", { gateway: g, ...ZU });
    expect(g.ausfuehren.mock.calls[0][1]).toEqual({ funktion: "F6", eingabe: { fremdtext: ["Frage: Verreist im November?",
      "Abfragen: besetzung_tag, frei_am_tag, stundenkonto, urlaub_uebersicht, eigene_dienste, qualifikation_ablauf"] } });
    expect(r).toMatchObject({ status: "ok", zuordnung: "modell", abfrage: { id: "urlaub_uebersicht" }, quelle: "berechnet" });
    expect(r.parameter).toEqual({ von: "2026-11-01", bis: "2026-11-30" });         // Parameter nur aus der Frage, nicht vom Modell
    expect(r.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
  });
  it("Regeltreffer: keine Zuordnung durch das Modell, kein zusätzlicher Schlüssel in der Antwort", async () => {
    const g = spion(wahl("urlaub_uebersicht"));
    const r = await ruf("Wer hat im November Urlaub?", { gateway: g, ...ZU });
    expect(r.abfrage.id).toBe("urlaub_uebersicht");
    expect(r.zuordnung).toBeUndefined();
    expect(g.ausfuehren).toHaveBeenCalledTimes(1);                                  // nur der erklärende Text
    expect(g.ausfuehren.mock.calls[0][1].eingabe.fremdtext[0]).toMatch(/^Frage: /);
  });
  it("falsche Antworten: unbekannte Kennung, Kennung außerhalb der Rolle, Satz statt Kennung, ohne Kennzeichnung, Fehler, Rückfall: „keine passende Abfrage“", async () => {
    const faelle = [wahl("loesche_alles"), wahl("urlaub_uebersicht; drop"), wahl("Ich nehme urlaub_uebersicht"), wahl(""), wahl("BESETZUNG_TAG"),
      { status: "fertig", ergebnis: { text: "urlaub_uebersicht" } }, { status: "fertig", ergebnis: { text: "urlaub_uebersicht" }, kennzeichnung: { kiGestuetzt: true } },
      { status: "rueckfall" }, null, { status: "fertig", ergebnis: { text: 5 }, kennzeichnung: KENN }];
    for (const a of faelle) expect((await ruf(OFFEN, { gateway: spion(a), ...ZU })).status, JSON.stringify(a)).toBe("keine_passende_abfrage");
    const g = { ausfuehren: vi.fn(async () => { throw new Error("ZEBRA-4711 Anna Weberknecht"); }) };
    const r = await ruf(OFFEN, { gateway: g, ...ZU });
    expect(r.status).toBe("keine_passende_abfrage"); expect(JSON.stringify(r)).not.toContain("ZEBRA");
  });
  it("Gesundheitsfrage, Namen, Kontaktdaten in der Frage: das Modell wird nicht gefragt", async () => {
    const g = spion(wahl("urlaub_uebersicht"));
    expect((await ruf("Wer ist krank?", { gateway: g, ...ZU })).status).toBe("abgelehnt");     // schon vor jeder Abfrage
    for (const f of ["Wetter bei Anna Weberknecht?", "Weberknecht Wetter"])
      expect((await ruf(f, { gateway: g, ...ZU })).status, f).toBe("keine_passende_abfrage");
    expect(g.ausfuehren).not.toHaveBeenCalled();
    /* Kontaktdaten werden vor jedem Aufruf entfernt (die Frage geht bereinigt hinaus). */
    await ruf("Wetter, erreichbar unter lena.brandt@sonnenhof.example oder 0421 1234567", { gateway: g, ...ZU });
    expect(JSON.stringify(g.ausfuehren.mock.calls)).not.toMatch(/lena|brandt|@|1234567/i);
  });
  it("Rolle: nur in den Katalog der Rolle; die Kennung einer nicht erlaubten Abfrage zählt nicht (Planung darf alle, aber Schichtverantwortung ist ausgeschlossen)", async () => {
    const g = spion(wahl("qualifikation_ablauf"), { status: "rueckfall" });
    const r = await ruf(OFFEN, { gateway: g, sitzung: S.planer, ...ZU });
    expect(r).toMatchObject({ status: "ok", zuordnung: "modell", abfrage: { id: "qualifikation_ablauf" } });
    expect(await fehlerCode(ruf(OFFEN, { gateway: g, sitzung: S.subplaner, ...ZU }))).toBe("KI_ROLLE");
    expect(await fehlerCode(ruf(OFFEN, { gateway: g, sitzung: S.mitarbeiter, ...ZU }))).toBe("KI_ROLLE");
  });
  it("Schalter aus, Freigabe fehlt, Bremse: das Gateway wird nie gerufen", async () => {
    const g = spion(wahl("urlaub_uebersicht"));
    expect(await fehlerCode(ruf(OFFEN, { gateway: g, schalter: undefined, ...ZU }))).toBe("KI_AUS");
    expect(await fehlerCode(ruf(OFFEN, { gateway: g, funktionenFreigegeben: [], ...ZU }))).toBe("KI_FUNKTION");
    expect(await fehlerCode(ruf(OFFEN, { gateway: g, bremse: () => ({ frei: false }), ...ZU }))).toBe("KI_LIMIT");
    expect(g.ausfuehren).not.toHaveBeenCalled();
  });
  it("die Pflicht „ausgeschlossenAm“ gilt auch für eine vom Modell gewählte Abfrage (offene Fälle gehören nicht in diese Schicht)", async () => {
    const g = spion(wahl("frei_am_tag"), { status: "rueckfall" });
    expect(await fehlerCode(frageAnDaten({ sitzung: S.leitung, frage: OFFEN, heute: HEUTE, ladeBestand: async () => bestand(daten()), schalter: AN, funktionenFreigegeben: ["F6"], gateway: g, modellZuordnung: true }))).toBe("KI_INTERN");
  });
  it("die Frage steht nie in der Ausgabe", async () => {
    const r = await ruf("Verreist im November? ZEBRA-4711", { gateway: spion(wahl("urlaub_uebersicht")), ...ZU });
    expect(JSON.stringify(r)).not.toContain("ZEBRA");
  });
});
