/* ==========================================================================
   INTELLIGENCE — F5 NACHRICHTEN-WERKSTATT, REST (WP-I30): Stichworte, vorformulierte Übersetzungen, Eingabewarnung

   Geprüft über die echte Funktion nachrichtenEntwurf (serverseitiger Kern). Feste Uhr (Parameter `heute`), keine Zufallswerte.
   Neu gegenüber Teil 1: freier Hinweis aus Stichworten im festen Rahmen (Eingabewarnung vor allem anderen), Übersetzungen (en, pl, tr)
   aus einem geschlossenen, vorformulierten Katalog (kein Modell), Stichworte und Fremdsprache über das Gateway nur mit Prüfung der Ausgabe.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { nachrichtenEntwurf, NACHRICHTEN_VORLAGEN, F5_GRENZEN, F5_GRUENDE, F5_STICHWORTE, NACHRICHTEN_SPRACHEN, UEBERSETZUNG_FREIGABE_HINWEIS, UEBERSETZUNG_MODELL_HINWEIS, UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS }
  from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const daten = () => betrieb();
const A = {
  schichtwechsel: { vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1" },
  planaenderung: { vorlage: "planaenderung", datum: "2026-11-04", einheit: "e2" },
  dienstplan_veroeffentlicht: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" },
  erinnerung_dienstplan: { vorlage: "erinnerung_dienstplan", monat: "2026-12" },
  dienstbeginn_erinnerung: { vorlage: "dienstbeginn_erinnerung", datum: "2026-11-05", dienstart: "N", einheit: "e2" },
};
const ruf = (anfrage, extra = {}, b = daten()) => nachrichtenEntwurf({ sitzung: S.leitung, anfrage, heute: HEUTE, ladeBestand: async () => bestand(b), schalter: AN,
  funktionenFreigegeben: ["F5"], ...extra });
const fehlerCode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const spion = (antwort) => ({ ausfuehren: vi.fn(async () => antwort) });
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true };
const STICH = "Teamsitzung am Freitag im Gruppenraum, Beginn 15 Uhr";

describe("Übersetzungen: geschlossene, vorformulierte Fassungen ohne Modell", () => {
  it("Sprachenliste ist geschlossen und eingefroren", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    expect(Object.isFrozen(NACHRICHTEN_SPRACHEN)).toBe(true);
  });
  it("Englisch: alle fünf Vorlagen exakt (Datum, Monat, Uhrzeit in der Sprache; Namen aus dem Betrieb unverändert)", async () => {
    const erw = {
      schichtwechsel: ["Shift change on Wednesday, 4 November 2026",
        "Hello, the shift schedule has changed for Wednesday, 4 November 2026. Shift: Früh (06:00 to 14:00). Area: Wohnbereich Lindenhof. Please check your schedule in CENTRIC. Thank you."],
      planaenderung: ["Schedule change on Wednesday, 4 November 2026",
        "Hello, the schedule has changed for Wednesday, 4 November 2026. Area: Wohnbereich Ahornweg. Please check your schedule in CENTRIC. Thank you."],
      dienstplan_veroeffentlicht: ["Schedule published: November 2026", "Hello, the schedule has been published. Month: November 2026. Please check your shifts in CENTRIC. Thank you."],
      erinnerung_dienstplan: ["Schedule reminder: December 2026", "Hello, a friendly reminder: please check your schedule in CENTRIC. Month: December 2026. Thank you."],
      dienstbeginn_erinnerung: ["Shift reminder: Thursday, 5 November 2026",
        "Hello, a friendly reminder about the start of your shift, if you are scheduled. Date: Thursday, 5 November 2026. Shift: Nacht (21:15 to 06:15). Area: Wohnbereich Ahornweg. Please check the schedule in CENTRIC. Thank you."],
    };
    for (const id of Object.keys(erw)) {
      const r = await ruf({ ...A[id], sprache: "en" });
      expect(r.status, id).toBe("ok");
      expect(r.entwurf, id).toEqual({ betreff: erw[id][0], text: erw[id][1] });
      expect(r.sprache).toBe("en");
      expect(r.uebersetzung).toEqual({ status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: false, hinweis: UEBERSETZUNG_FREIGABE_HINWEIS });
      expect(r.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
      expect(r.gesendet).toBe(false);
      const de = await ruf(A[id]);
      expect(r.original).toEqual(de.entwurf);                   // die deutsche Fassung steht daneben
      expect(r.empfaenger).toEqual(de.empfaenger);              // Empfänger sind sprachunabhängig
    }
  });
  it("Polnisch und Türkisch: Datum, Monat und Uhrzeit in der Sprache", async () => {
    const pl = await ruf({ ...A.schichtwechsel, sprache: "pl" });
    expect(pl.entwurf.betreff).toBe("Aktualizacja dotycząca zmiany roboczej: środa, 4 listopada 2026");
    expect(pl.entwurf.text).toContain("Dzień dobry, zaktualizowano informacje o poniższej zmianie roboczej. Data: środa, 4 listopada 2026. Zmiana: Früh (od 06:00 do 14:00). Obszar: Wohnbereich Lindenhof.");
    expect(pl.entwurf.text).not.toMatch(/dyżur/i);
    const plVer = await ruf({ ...A.dienstplan_veroeffentlicht, sprache: "pl" });
    expect(plVer.entwurf.betreff).toBe("Opublikowano grafik pracy: listopad 2026");
    expect(plVer.entwurf.text).toContain("Prosimy o sprawdzenie swoich zmian w CENTRIC.");
    const tr = await ruf({ ...A.schichtwechsel, sprache: "tr" });
    expect(tr.entwurf.betreff).toBe("Vardiya değişikliği: 4 Kasım 2026, Çarşamba");
    expect(tr.entwurf.text).toContain("Etkilenen vardiya: Früh (06:00 - 14:00), bölüm: Wohnbereich Lindenhof.");
    const trVer = await ruf({ ...A.dienstplan_veroeffentlicht, sprache: "tr" });
    expect(trVer.entwurf.betreff).toBe("Çalışma planı yayımlandı: Kasım 2026");
    expect(trVer.entwurf.text).toContain("çalışma planı yayımlandı.");
    const trBeg = await ruf({ ...A.dienstbeginn_erinnerung, sprache: "tr" });
    expect(trBeg.entwurf.text).toBe("Merhaba, vardiyanız varsa başlangıç saatini hatırlatmak isteriz. Tarih: 5 Kasım 2026, Perşembe. Vardiya: Nacht (21:15 - 06:15). Bölüm: Wohnbereich Ahornweg. Lütfen CENTRIC'teki çalışma planınızı kontrol edin. Teşekkürler.");
    expect((await ruf({ ...A.erinnerung_dienstplan, sprache: "tr" })).entwurf.betreff).toBe("Çalışma planı hatırlatması: Aralık 2026");
  });
  it("„de“ ausdrücklich = ohne Angabe (keine zusätzlichen Schlüssel)", async () => {
    expect(await ruf({ ...A.schichtwechsel, sprache: "de" })).toEqual(await ruf(A.schichtwechsel));
    expect(Object.keys(await ruf(A.schichtwechsel)).sort()).toEqual(["empfaenger", "entwurf", "funktion", "gekuerzt", "gesendet", "modell", "quelle", "status", "vorlage"]);
  });
  it("jede Vorlage in jeder Sprache an jedem Tag des Jahres: nie zu Unrecht abgelehnt, kein offener Platzhalter, Grenzen eingehalten", async () => {
    const b = daten();
    for (const sprache of ["en", "pl", "tr"]) {
      for (const v of NACHRICHTEN_VORLAGEN) {
        for (let i = 0; i < 366; i += 3) {
          const d = new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10);
          const a = { ...A[v.id], sprache, ...(A[v.id].datum ? { datum: d } : { monat: d.slice(0, 7) }) };
          const r = await ruf(a, {}, b);
          expect(r.status, `${sprache} ${v.id} ${d}`).toBe("ok");
          expect(r.entwurf.text).not.toMatch(/[{}]|\u0000/);
          expect([...r.entwurf.text].length).toBeLessThanOrEqual(F5_GRENZEN.text);
          expect([...r.entwurf.betreff].length).toBeLessThanOrEqual(F5_GRENZEN.betreff);
        }
      }
    }
  });
  it("unbekannte oder ungültige Sprache: KI_EINGABE, ohne den Wert zu nennen", async () => {
    for (const sprache of ["fr", "EN", "ru", "", 1, null, ["en"], { de: 1 }, "de ", "en\n"]) {
      let fehler;
      try { await ruf({ ...A.schichtwechsel, sprache }); } catch (e) { fehler = e; }
      expect(fehler && fehler.code, String(sprache)).toBe("KI_EINGABE");
      expect(fehler.message).toBe("Anfrage ungültig.");
    }
  });
  it("Entwurfsregel und Vergangenheit gelten in jeder Sprache; ein Verbotswort im Betriebsnamen verweigert auch die Übersetzung", async () => {
    const b = daten(); b.einstellungen = { planFreigabePflicht: true }; b.freigaben = { "2026-11": { von: "l1" } };
    for (const sprache of ["en", "pl", "tr"]) {
      expect(await ruf({ ...A.schichtwechsel, datum: "2026-12-05", sprache }, {}, b)).toMatchObject({ status: "abgelehnt", grund: "entwurf" });
      expect(await ruf({ ...A.schichtwechsel, datum: "2026-11-01", sprache })).toMatchObject({ status: "abgelehnt", grund: "vergangen" });
      for (const wort of ["Urlaub", "Station Grippe", "info@sonnenhof.example", "0421 1234567"]) {
        const c = daten(); c.einheiten = c.einheiten.map((e) => (e.id === "e1" ? { ...e, name: wort } : e));
        const r = await ruf({ ...A.schichtwechsel, sprache }, {}, c);
        expect(r, `${sprache} ${wort}`).toMatchObject({ status: "abgelehnt", grund: "verbotener_inhalt" });
        expect(r.entwurf).toBeUndefined(); expect(r.original).toBeUndefined(); expect(r.empfaenger).toBeUndefined();
      }
    }
  });
  it("ein Personenname in einem Einheitsnamen wird auch in der Übersetzung verweigert (Sperrliste gilt weiter)", async () => {
    const b = daten(); b.einheiten = b.einheiten.map((e) => (e.id === "e1" ? { ...e, name: "Station Weberknecht" } : e));
    for (const sprache of ["de", "en", "pl", "tr"]) expect((await ruf({ ...A.schichtwechsel, sprache }, {}, b)).grund, sprache).toBe("verbotener_inhalt");
  });
  it("Gateway: für Vorlagen in Fremdsprache wird NIE ein Modell gerufen (nur der vorformulierte Katalog)", async () => {
    const g = spion({ status: "fertig", ergebnis: { text: "Hello {Datum}" }, kennzeichnung: KENN });
    for (const sprache of ["en", "pl", "tr"]) await ruf({ ...A.schichtwechsel, sprache }, { gateway: g });
    expect(g.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("Stichworte: fester Rahmen, Eingabewarnung vor allem anderen", () => {
  it("ohne Gateway: deterministischer Entwurf im festen Rahmen, alle Beschäftigten als Empfänger, nichts gesendet", async () => {
    const r = await ruf({ vorlage: "freitext", stichworte: STICH });
    expect(r).toEqual({ funktion: "F5", quelle: "vorlage", gesendet: false, vorlage: { id: "freitext", titel: "Hinweis der Planung" }, status: "ok",
      entwurf: { betreff: "Hinweis der Planung", text: "Guten Tag, ein Hinweis der Planung: Teamsitzung am Freitag im Gruppenraum, Beginn 15 Uhr. Vielen Dank." },
      empfaenger: [{ personId: "sv1", name: "Svetlana Iwanowa" }, { personId: "a1", name: "Anna Weberknecht" }, { personId: "a2", name: "Jörg Müller-Lüdenscheidt" }, { personId: "a3", name: "Zoë Nguyen" }],
      gekuerzt: false, modell: { status: "nicht_verfuegbar", text: "nicht verfügbar" } });
  });
  it("die Vorlage „freitext“ gehört nicht zum geschlossenen Katalog (nur dieser eine Weg, mit Warnung)", () => {
    expect(NACHRICHTEN_VORLAGEN.map((v) => v.id)).not.toContain("freitext");
  });
  it("Satzzeichen und Großschreibung werden ergänzt; Leerraum und Steuerzeichen werden bereinigt", async () => {
    expect((await ruf({ vorlage: "freitext", stichworte: "  neue   Schlüssel\tliegen   bereit!  " })).entwurf.text).toBe("Guten Tag, ein Hinweis der Planung: Neue Schlüssel liegen bereit! Vielen Dank.");
    expect((await ruf({ vorlage: "freitext", stichworte: "ab​ge\u0007sagt" })).entwurf.text).toContain("Abgesagt.");
  });
  const GESPERRT = ["Anna ist krank", "Attest liegt vor", "Rückfragen an info@sonnenhof.example", "Anruf 0421 1234567", "Frau Weberknecht kommt später",
    "Zoë Nguyen übernimmt", "Chemo-Termin", "Schwangerschaft", "K r a n k", "bitte {Datum} nutzen", "Urlaub streichen", "Quarantäne auf Station", "AU abgeben"];
  for (const s of GESPERRT) {
    it(`Eingabewarnung: „${s.slice(0, 18)}…“ wird abgelehnt (eingabe_gesperrt), nichts wiederholt, kein Modellaufruf`, async () => {
      const g = spion({ status: "fertig", ergebnis: { text: "Ein Hinweis." }, kennzeichnung: KENN });
      const r = await ruf({ vorlage: "freitext", stichworte: s }, { gateway: g });
      expect(r).toMatchObject({ funktion: "F5", gesendet: false, status: "abgelehnt", grund: "eingabe_gesperrt", text: F5_GRUENDE.eingabe_gesperrt });
      expect(r.entwurf).toBeUndefined(); expect(r.empfaenger).toBeUndefined();
      expect(JSON.stringify(r)).not.toContain(s.split(" ")[0] === "Anna" ? "Anna ist" : s);
      expect(g.ausfuehren).not.toHaveBeenCalled();
    });
  }
  it("harmlose Stichworte mit Zahlen und Ortsangaben bleiben möglich", async () => {
    for (const s of ["Frühstück um 8 Uhr", "Neue Station 3 ab Montag", "Parkplatz hinter dem Haus gesperrt", "Fortbildung Brandschutz 12 Uhr Raum 2"])
      expect((await ruf({ vorlage: "freitext", stichworte: s })).status, s).toBe("ok");
  });
  it("Länge und Form: zu kurz, zu lang, kein Text, fremde Schlüssel, Liste: KI_EINGABE (ohne den Text zu nennen)", async () => {
    const schlecht = [{ vorlage: "freitext" }, { vorlage: "freitext", stichworte: "ab" }, { vorlage: "freitext", stichworte: "x".repeat(F5_STICHWORTE.max + 1) },
      { vorlage: "freitext", stichworte: 5 }, { vorlage: "freitext", stichworte: ["Hallo zusammen"] }, { vorlage: "freitext", stichworte: STICH, datum: "2026-11-04" },
      { vorlage: "freitext", stichworte: STICH, empfaenger: ["a1"] }, { vorlage: "freitext", stichworte: "​​​" }];
    for (const a of schlecht) {
      let fehler; try { await ruf(a); } catch (e) { fehler = e; }
      expect(fehler && fehler.code, JSON.stringify(a)).toBe("KI_EINGABE");
      expect(fehler.message).toBe("Anfrage ungültig.");
    }
    expect((await ruf({ vorlage: "freitext", stichworte: "x".repeat(F5_STICHWORTE.max) })).status).toBe("ok");
    expect((await ruf({ vorlage: "freitext", stichworte: "abc" })).status).toBe("ok");
  });
  it("Schalter aus, Rolle ohne F5, ohne Freigabe: die Reihenfolge ist unverändert (vor der Stichwortprüfung)", async () => {
    const a = { vorlage: "freitext", stichworte: STICH };
    expect(await fehlerCode(ruf(a, { schalter: undefined }))).toBe("KI_AUS");
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber"]) expect(await fehlerCode(ruf(a, { sitzung: { ...S.leitung, rolle } })), rolle).toBe("KI_ROLLE");
    expect(await fehlerCode(ruf(a, { funktionenFreigegeben: [] }))).toBe("KI_FUNKTION");
  });
  it("kein Tag, kein Plan: ein Hinweis darf auch bei Monaten ohne Veröffentlichung entworfen werden (der Mensch schreibt ihn, nichts wird übernommen)", async () => {
    const b = daten(); b.einstellungen = { planFreigabePflicht: true }; b.freigaben = {};
    expect((await ruf({ vorlage: "freitext", stichworte: STICH }, {}, b)).status).toBe("ok");
  });
});

describe("Stichworte über das Gateway (Attrappe): nur die geprüften Stichworte, Ausgabe wird geprüft", () => {
  it("Aufruf: genau einer, Funktion F5, nur die bereinigten Stichworte als Fremdtext — nie Namen, Datum, Plan", async () => {
    const g = spion({ status: "fertig", ergebnis: { text: "Wir treffen uns am Freitag im Gruppenraum zur Teamsitzung; Beginn ist um 15 Uhr." }, kennzeichnung: KENN });
    const r = await ruf({ vorlage: "freitext", stichworte: STICH }, { gateway: g });
    expect(g.ausfuehren).toHaveBeenCalledTimes(1);
    expect(g.ausfuehren.mock.calls[0][1]).toEqual({ funktion: "F5", eingabe: { fremdtext: [`Stichworte: ${STICH}`] } });
    expect(r.entwurf.text).toBe("Wir treffen uns am Freitag im Gruppenraum zur Teamsitzung; Beginn ist um 15 Uhr.");
    expect(r.entwurf.betreff).toBe("Hinweis der Planung");
    expect(r.modell).toEqual({ status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } });
    expect(r.empfaenger.map((e) => e.personId)).toEqual(["sv1", "a1", "a2", "a3"]);        // Empfänger bleiben die berechneten
  });
  it("Ausgabe mit neuer Zahl, Gesundheits-, Kontakt- oder Namensangabe, zu lang, ohne Kennzeichnung, Fehler: deterministischer Text bleibt", async () => {
    const det = (await ruf({ vorlage: "freitext", stichworte: STICH })).entwurf.text;
    const faelle = [
      { status: "fertig", ergebnis: { text: "Teamsitzung um 16 Uhr im Gruppenraum." }, kennzeichnung: KENN },
      { status: "fertig", ergebnis: { text: "Teamsitzung, Anna Weberknecht ist krank." }, kennzeichnung: KENN },
      { status: "fertig", ergebnis: { text: "Teamsitzung um 15 Uhr, Fragen an info@sonnenhof.example" }, kennzeichnung: KENN },
      { status: "fertig", ergebnis: { text: "Teamsitzung um 15 Uhr, {Datum}" }, kennzeichnung: KENN },
      { status: "fertig", ergebnis: { text: `Teamsitzung ${"x".repeat(F5_GRENZEN.text)}` }, kennzeichnung: KENN },
      { status: "fertig", ergebnis: { text: "Teamsitzung um 15 Uhr." } }, { status: "fertig", ergebnis: { text: "Teamsitzung um 15 Uhr." }, kennzeichnung: { kiGestuetzt: true } },
      { status: "rueckfall" }, null, { status: "fertig", ergebnis: { text: " " }, kennzeichnung: KENN },
    ];
    for (const antwort of faelle) {
      const r = await ruf({ vorlage: "freitext", stichworte: STICH }, { gateway: spion(antwort) });
      expect(r.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
      expect(r.entwurf.text).toBe(det);
    }
    const r = await ruf({ vorlage: "freitext", stichworte: STICH }, { gateway: { ausfuehren: async () => { throw new Error("ZEBRA-4711 Anna Weberknecht"); } } });
    expect(r.modell.status).toBe("nicht_verfuegbar"); expect(JSON.stringify(r)).not.toContain("ZEBRA");
  });
});

describe("Stichworte in Fremdsprache: nur über das Gateway, sonst deutscher Text mit Hinweis", () => {
  const FREI = { vorlage: "freitext", stichworte: STICH, sprache: "pl" };
  it("ohne Gateway: der Text bleibt deutsch, die Übersetzung ist „nicht verfügbar“", async () => {
    const r = await ruf(FREI);
    expect(r.entwurf.text).toBe("Guten Tag, ein Hinweis der Planung: Teamsitzung am Freitag im Gruppenraum, Beginn 15 Uhr. Vielen Dank.");
    expect(r.sprache).toBe("pl");
    expect(r.uebersetzung).toEqual({ status: "nicht_verfuegbar", geprueft: false, hinweis: UEBERSETZUNG_NICHT_VERFUEGBAR_HINWEIS });
    expect(r.uebersetzung.hinweis).not.toContain("vorformuliert");
    expect(r.original).toBeUndefined();
  });
  it("mit Gateway: übersetzter Text wird übernommen, deutsche Fassung daneben, als nicht geprüft gekennzeichnet", async () => {
    const g = spion({ status: "fertig", ergebnis: { text: "Spotkanie zespołu w piątek w sali grupowej, początek o 15." }, kennzeichnung: KENN });
    const r = await ruf(FREI, { gateway: g });
    expect(g.ausfuehren.mock.calls[0][1]).toEqual({ funktion: "F5", eingabe: { fremdtext: [`Stichworte: ${STICH}`, "Sprache: pl"] } });
    expect(r.entwurf).toEqual({ betreff: "Informacja z działu planowania", text: "Spotkanie zespołu w piątek w sali grupowej, początek o 15." });
    expect(r.uebersetzung).toEqual({ status: "modell", geprueft: false, hinweis: UEBERSETZUNG_MODELL_HINWEIS });
    expect(r.original.text).toContain("Teamsitzung am Freitag");
    expect(r.modell).toEqual({ status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } });
  });
  it("übersetzter Text mit neuer Zahl, Kontakt oder Personenname wird verworfen: deutscher Text", async () => {
    for (const t of ["Spotkanie o 16.", "Spotkanie, pytania: info@sonnenhof.example", "Spotkanie, Anna Weberknecht przyjdzie o 15.", "Spotkanie {Datum} o 15."]) {
      const r = await ruf(FREI, { gateway: spion({ status: "fertig", ergebnis: { text: t }, kennzeichnung: KENN }) });
      expect(r.uebersetzung.status, t).toBe("nicht_verfuegbar");
      expect(r.entwurf.text, t).toContain("Guten Tag");
    }
  });
  it("Eingabewarnung gilt vor der Übersetzung: gesperrte Stichworte erreichen das Gateway nie", async () => {
    const g = spion({ status: "fertig", ergebnis: { text: "x" }, kennzeichnung: KENN });
    for (const sprache of ["en", "pl", "tr"]) {
      const r = await ruf({ vorlage: "freitext", stichworte: "Anna ist krank", sprache }, { gateway: g });
      expect(r.grund).toBe("eingabe_gesperrt");
    }
    expect(g.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("Eingabewarnung auch für englische, polnische und türkische Gesundheits- und Abwesenheitswörter (C-1)", () => {
  const FREMD = ["Colleague is sick today", "Tom is ill", "She is pregnant", "Back from hospital", "He is on leave", "Flu in the team",
    "Kollege jest chory", "Zwolnienie od lekarza", "Urlop w piatek", "Ayse hasta bugun", "Yillik izin Cuma", "Rapor aldi"];
  for (const s of FREMD) {
    it(`„${s}“ wird abgelehnt, kein Modellaufruf`, async () => {
      const g = spion({ status: "fertig", ergebnis: { text: "Ein Hinweis." }, kennzeichnung: KENN });
      for (const sprache of ["de", "en"]) {
        const r = await ruf({ vorlage: "freitext", stichworte: s, sprache }, { gateway: g });
        expect(r).toMatchObject({ status: "abgelehnt", grund: "eingabe_gesperrt" });
      }
      expect(g.ausfuehren).not.toHaveBeenCalled();
    });
  }
  it("Gegenprobe: ähnliche deutsche Wörter bleiben zulässig", async () => {
    for (const s of ["Chorprobe am Freitag im Saal", "Illustrationen für den Aushang mitbringen", "Flur 2 wird gestrichen", "Bitte den Griff am Schrank melden"]) {
      expect((await ruf({ vorlage: "freitext", stichworte: s })).status, s).toBe("ok");
    }
  });
  it("auch ein Modelltext mit fremdsprachigem Gesundheitswort wird verworfen", async () => {
    const g = spion({ status: "fertig", ergebnis: { text: "A colleague is sick." }, kennzeichnung: KENN });
    const r = await ruf({ vorlage: "freitext", stichworte: STICH, sprache: "en" }, { gateway: g });
    expect(g.ausfuehren).toHaveBeenCalledTimes(1);
    expect(r.uebersetzung.status).toBe("nicht_verfuegbar");
    expect(JSON.stringify(r)).not.toContain("sick");
  });
});
