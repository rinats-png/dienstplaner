/* ==========================================================================
   AUFBEWAHRUNG

   Der Löschlauf greift tief: Er entfernt Plandaten unwiderruflich und
   überschreibt Namen. Ein Fehler hier ist nicht rückgängig zu machen — und
   ein zu zaghafter Fehler ist ein Datenschutzverstoß. Beide Richtungen
   werden hier geprüft.

   Aufruf: npm run pruefung:aufbewahrung
   ========================================================================== */

import { describe, it, expect } from "vitest";
import {
  minusMonate, fristen, stichtage, vorschau, raeumen, anonymisiere,
  berichtstext, VORGABE, PLANDATEN_MINDEST, UEBERGABEN_AUFBEWAHRUNG,
} from "../src/aufbewahrung.js";
import { BRANCHENMODULE, MODULDATEN_AUFBEWAHRUNG, BEWACHV_FRISTTYPEN, BEWACHV_FRISTTYPEN_BERECHENBAR } from "../server/lib/branchenmodule.mjs";
import { LOESCHREGELN, gesperrteArten, vorlaeufigeRegeln, regelStatus } from "../server/lib/loeschregeln.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM, wirksameRegeln } from "../server/lib/regelregister.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { loeschlaufSperre } from "../server/lib/loeschlauf-sperre.mjs";

const HEUTE = "2026-08-14";

/** Ein Betrieb mit allem, was der Löschlauf anfassen kann. */
function betrieb(zusatz = {}) {
  return {
    id: "m1",
    personen: [
      { id: "p1", vorname: "Anna", nachname: "Berg", email: "a@b.de",
        personalnummer: "4711", austritt: null },
      /* Vor über sechs Monaten ausgetreten — fällig. */
      { id: "p2", vorname: "Bernd", nachname: "Klar", email: "b@c.de",
        personalnummer: "4712", austritt: "2025-11-30",
        einschraenkungen: { keineNacht: true } },
      /* Erst letzten Monat ausgetreten — noch nicht fällig. */
      { id: "p3", vorname: "Carla", nachname: "Dorn", austritt: "2026-07-31" },
      /* Schon anonymisiert — darf nicht erneut gezählt werden. */
      { id: "p4", vorname: "", nachname: "Ausgeschieden 0004", anonym: true,
        austritt: "2020-01-01" },
    ],
    abweichungen: {
      "p1|2024-01-15": "F",          // älter als 24 Monate → weg
      "p1|2026-08-01": "S",          // aktuell → bleibt
      "p2|2023-06-30": "N",          // weg
      "kaputt": "X",                 // ohne Datum → bleibt
    },
    erfassung: { "p1|2024-02-01": { start: "06:00" }, "p1|2026-07-01": { start: "06:00" } },
    einstempeln: { "p1|2023-12-24": { kommen: "05:58" } },
    aenderungen: [
      { id: "c1", personId: "p1", datum: "2024-01-15", von: "-", nach: "F" },
      { id: "c2", personId: "p1", datum: "2026-08-01", von: "F", nach: "S" },
    ],
    abwesenheiten: [
      /* Vor über drei Monaten beendet, mit Freitext → Text geht */
      { id: "a1", personId: "p1", art: "krank", von: "2026-01-05", bis: "2026-01-12",
        notiz: "Bandscheibenvorfall" },
      /* Vor über drei Monaten beendet, ohne Text → bleibt unberührt */
      { id: "a2", personId: "p1", art: "urlaub", von: "2026-02-01", bis: "2026-02-14", notiz: "" },
      /* Erst letzte Woche → Text bleibt */
      { id: "a3", personId: "p3", art: "krank", von: "2026-08-03", bis: "2026-08-07",
        notiz: "Grippaler Infekt" },
    ],
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3,
      zuletztGeraeumt: null },
    ...zusatz,
  };
}

describe("minusMonate", () => {
  it("rechnet einfache Fälle", () => {
    expect(minusMonate("2026-08-14", 3)).toBe("2026-05-14");
    expect(minusMonate("2026-08-14", 24)).toBe("2024-08-14");
  });
  it("springt über den Jahreswechsel", () => {
    expect(minusMonate("2026-02-10", 3)).toBe("2025-11-10");
    expect(minusMonate("2026-01-31", 13)).toBe("2024-12-31");
  });
  it("deckelt auf den letzten Tag des Zielmonats", () => {
    /* Der 31. März minus ein Monat ist der 28. Februar — nicht der 3. März. */
    expect(minusMonate("2026-03-31", 1)).toBe("2026-02-28");
    expect(minusMonate("2024-03-31", 1)).toBe("2024-02-29");   // Schaltjahr
    expect(minusMonate("2026-05-31", 1)).toBe("2026-04-30");
  });
});

describe("fristen", () => {
  it("nimmt die Vorgaben, wenn nichts gesetzt ist", () => {
    const f = fristen({});
    expect(f.plandatenMonate).toBe(VORGABE.plandatenMonate);
    expect(f.stammdatenMonate).toBe(VORGABE.stammdatenMonate);
    expect(f.gruendeMonate).toBe(VORGABE.gruendeMonate);
  });
  it("ignoriert Unsinn und fällt auf die Vorgabe zurück", () => {
    const f = fristen({ aufbewahrung: { plandatenMonate: 0, stammdatenMonate: -3,
      gruendeMonate: "acht" } });
    expect(f.plandatenMonate).toBe(24);
    expect(f.stammdatenMonate).toBe(6);
    expect(f.gruendeMonate).toBe(3);
  });
  it("übernimmt gesetzte Werte", () => {
    expect(fristen({ aufbewahrung: { plandatenMonate: 36 } }).plandatenMonate).toBe(36);
  });
});

describe("stichtage", () => {
  it("rechnet je Frist einen eigenen Stichtag", () => {
    const st = stichtage(betrieb(), HEUTE);
    expect(st.plan).toBe("2024-08-14");
    expect(st.stamm).toBe("2026-02-14");
    expect(st.grund).toBe("2026-05-14");
  });
});

describe("vorschau", () => {
  const v = vorschau(betrieb(), HEUTE);

  it("findet genau die fälligen Personen", () => {
    expect(v.personen.map((p) => p.id)).toEqual(["p2"]);
  });
  it("überspringt bereits Anonymisierte", () => {
    expect(v.personen.some((p) => p.id === "p4")).toBe(false);
  });
  it("zählt alte Plandaten je Feld", () => {
    expect(v.plandaten.abweichungen).toBe(2);
    expect(v.plandaten.erfassung).toBe(1);
    expect(v.plandaten.einstempeln).toBe(1);
    expect(v.planSumme).toBe(4);
  });
  it("zählt Schlüssel ohne Datum nicht mit", () => {
    /* "kaputt" hat kein Datum und darf nicht als fällig gelten. */
    expect(v.plandaten.abweichungen).toBe(2);
  });
  it("zählt alte Änderungsvermerke", () => {
    expect(v.aenderungen).toBe(1);
  });
  it("zählt nur Gründe, die es gibt und deren Abwesenheit vorbei ist", () => {
    expect(v.gruende).toBe(1);
  });
  it("verändert den Betrieb nicht", () => {
    const m = betrieb();
    const vorher = JSON.stringify(m);
    vorschau(m, HEUTE);
    expect(JSON.stringify(m)).toBe(vorher);
  });
  it("warnt nicht bei einer zulässigen Frist", () => {
    expect(v.warnung).toBe(null);
  });
  it("warnt unter der Grenze des § 16 Abs. 2 ArbZG", () => {
    const kurz = vorschau(betrieb({ aufbewahrung: { plandatenMonate: 12 } }), HEUTE);
    expect(kurz.warnung).toMatch(/16 Abs. 2/);
    expect(PLANDATEN_MINDEST).toBe(24);
  });
  it("nennt § 16 Abs. 2 als Mindestfrist für Mehrarbeitsnachweise, nicht für alle Plandaten (T-06)", () => {
    const kurz = vorschau(betrieb({ aufbewahrung: { plandatenMonate: 12 } }), HEUTE);
    expect(kurz.warnung).toMatch(/Mindestaufbewahrung/);
    expect(kurz.warnung).toMatch(/über acht Stunden werktäglich/);
    expect(kurz.warnung).toMatch(/Mehrarbeitsnachweise/);
    expect(kurz.warnung).toMatch(/nicht für alle Plandaten/);
    /* Kein pauschales Rechtsurteil im Warntext. */
    expect(kurz.warnung).not.toMatch(/rechtswidrig/i);
  });
});

describe("anonymisiere", () => {
  const p = anonymisiere({ id: "p9", vorname: "Dora", nachname: "Eich", email: "d@e.de",
    telefon: "0170", personalnummer: "9", einschraenkungen: { keineNacht: true },
    wochenstunden: 30, rolle: "mitarbeiter" });

  it("behält die Kennung", () => { expect(p.id).toBe("p9"); });
  it("löscht Name und Kontakt", () => {
    expect(p.vorname).toBe("");
    expect(p.email).toBe("");
    expect(p.telefon).toBe("");
    expect(p.personalnummer).toBe("");
    expect(p.nachname).not.toMatch(/Eich/);
  });
  it("löscht die Schutzangaben", () => {
    expect(p.einschraenkungen).toEqual({});
  });
  it("behält, was der Plan noch braucht", () => {
    expect(p.wochenstunden).toBe(30);
    expect(p.rolle).toBe("mitarbeiter");
  });
  it("setzt das Kennzeichen", () => { expect(p.anonym).toBe(true); });
  it("entfernt Art.-9-, Kontakt-, Lohn-ID- und Geheimnisfelder vollständig, erhält Plan-/Buchungsstruktur", () => {
    const voll = anonymisiere({
      id: "p42", vorname: "Eva", nachname: "Muster", email: "e@m.de", emailVorher: "alt@m.de",
      emailGeaendert: "2026-01-01", telefon: "0171", mobil: "0172", anschrift: "Weg 1",
      geburtstag: "1990-01-01", geburtsdatum: "1990-01-01", personalnummer: "42",
      frueherePersonalnummern: ["41"], notiz: "intern", notizen: [{ text: "geheim" }],
      notfallkontakt: { name: "A" }, notfall: "0173",
      mutterschutz: { bis: "2026-06-01" }, mutterschutzEinwilligungen: [{ art: "nacht" }],
      schwerbehindert: true, nachtvorsorge: "2026-05-01",
      iban: "DE00123", steuerId: "12345678901", sozialversicherung: "12010190M123",
      pushSchluessel: { endpoint: "https://p" }, kalenderVerweis: "kv", kalenderGeheim: "kg",
      kalenderStand: "2026-01-02", zustellung: { kanal: "email" },
      schutz: { aktiv: true }, zusatzurlaubSbv: 5, urlaubVorarbeitgeber: 3,
      einschraenkungen: { keineNacht: true },
      wochenstunden: 38.5, rolle: "mitarbeiter", bereich: "A",
      kontobuchungen: [{ id: "b1", wert: 2, grund: "Sonderleistung" }],
    });
    for (const k of [
      "mutterschutz", "mutterschutzEinwilligungen", "schwerbehindert", "nachtvorsorge",
      "mobil", "geburtsdatum", "emailVorher", "emailGeaendert", "notfallkontakt", "notfall", "notizen",
      "iban", "steuerId", "sozialversicherung",
      "pushSchluessel", "kalenderVerweis", "kalenderGeheim", "kalenderStand", "zustellung",
      "frueherePersonalnummern", "schutz", "zusatzurlaubSbv", "urlaubVorarbeitgeber",
    ]) {
      expect(k in voll, `Feld ${k} muss fehlen`).toBe(false);
    }
    expect(voll.wochenstunden).toBe(38.5);
    expect(voll.bereich).toBe("A");
    expect(voll.kontobuchungen).toEqual([{ id: "b1", wert: 2, grund: "" }]);
    expect(voll.anonym).toBe(true);
    expect(voll.nachname).toBe("Ausgeschieden p42");
  });
});

describe("raeumen", () => {
  const { mandant: neu, bericht } = raeumen(betrieb(), HEUTE);

  it("anonymisiert die fällige Person und nur sie", () => {
    const p2 = neu.personen.find((p) => p.id === "p2");
    const p3 = neu.personen.find((p) => p.id === "p3");
    expect(p2.anonym).toBe(true);
    expect(p2.anonymSeit).toBe(HEUTE);
    expect(p3.vorname).toBe("Carla");
  });
  it("löscht alte Plandaten", () => {
    expect(neu.abweichungen["p1|2024-01-15"]).toBeUndefined();
    expect(neu.abweichungen["p2|2023-06-30"]).toBeUndefined();
    expect(neu.erfassung["p1|2024-02-01"]).toBeUndefined();
    expect(neu.einstempeln["p1|2023-12-24"]).toBeUndefined();
  });
  it("behält aktuelle Plandaten", () => {
    expect(neu.abweichungen["p1|2026-08-01"]).toBe("S");
    expect(neu.erfassung["p1|2026-07-01"]).toBeTruthy();
  });
  it("behält Schlüssel ohne Datum", () => {
    expect(neu.abweichungen["kaputt"]).toBe("X");
  });
  it("löscht nur den Freitext, nicht die Abwesenheit", () => {
    const a1 = neu.abwesenheiten.find((a) => a.id === "a1");
    expect(a1).toBeTruthy();
    expect(a1.art).toBe("krank");
    expect(a1.von).toBe("2026-01-05");
    expect(a1.notiz).toBe("");
    expect(a1.grundGeloescht).toBe(HEUTE);
  });
  it("lässt junge Gründe stehen", () => {
    expect(neu.abwesenheiten.find((a) => a.id === "a3").notiz).toBe("Grippaler Infekt");
  });
  it("rührt Abwesenheiten ohne Text nicht an", () => {
    const a2 = neu.abwesenheiten.find((a) => a.id === "a2");
    expect(a2.grundGeloescht).toBeUndefined();
  });
  it("vermerkt den Lauf", () => {
    expect(neu.aufbewahrung.zuletztGeraeumt).toBe(HEUTE);
  });
  it("verändert den ursprünglichen Betrieb nicht", () => {
    const m = betrieb();
    const vorher = JSON.stringify(m);
    raeumen(m, HEUTE);
    expect(JSON.stringify(m)).toBe(vorher);
  });
  it("ist wiederholbar — der zweite Lauf findet nichts mehr", () => {
    const zweiter = raeumen(neu, HEUTE);
    expect(zweiter.bericht.gesamt).toBe(0);
  });
  it("vermerkt den Lauf auch, wenn nichts fällig war", () => {
    const leer = raeumen({ personen: [], aufbewahrung: {} }, HEUTE);
    expect(leer.bericht.gesamt).toBe(0);
    expect(leer.mandant.aufbewahrung.zuletztGeraeumt).toBe(HEUTE);
  });
  it("schreibt einen lesbaren Bericht", () => {
    expect(berichtstext(bericht)).toMatch(/1 Person anonymisiert/);
    expect(berichtstext(bericht)).toMatch(/4 Plan- und Zeiteinträge/);
    expect(berichtstext({ gesamt: 0 })).toMatch(/Nichts fällig/);
  });
  it("beugt die Zahlwörter", () => {
    /* „1 Änderungsvermerke gelöscht" stand so in der Rückfrage, die vor
       einem unwiderruflichen Schritt erscheint. */
    expect(berichtstext(bericht)).toMatch(/1 Änderungsvermerk gelöscht/);
    expect(berichtstext(bericht)).toMatch(/1 Abwesenheitsgrund entfernt/);
    expect(berichtstext({ gesamt: 2, personen: [1, 2], planSumme: 0,
      aenderungen: 0, gruende: 0 })).toMatch(/2 Personen anonymisiert/);
  });
});

/* ------------------------------------------------------------------------
   T-08 (L-10, FACH-06, RET-002): Wachbuch-/Objektberichtsfelder ohne
   BewachV-Fristtyp werden auch bei geprüfter Regel nicht gelöscht.
   ------------------------------------------------------------------------ */
describe("T-08: BewachV-Fristtyp vor Löschung von Wachbuch-/Objektberichtsdaten", () => {
  const HEUTE_T8 = "2026-11-03";
  const GEPRUEFT = { ...MODULDATEN_AUFBEWAHRUNG, pruefstatus: "geprueft", geprueftAm: "2026-11-01T00:00:00.000Z",
    geprueftVon: "fach", gueltigAb: "2026-01-01" };
  const m0 = () => ({ id: "m1", aufbewahrung: {}, personen: [{ id: "a1", nachname: "A" }],
    wachbuch: { "w1|2023-05-01": { id: "w1", text: "Kontrollgang" }, "w2|2026-10-01": { id: "w2", text: "Übergabe" } },
    postenPlan: { "a1|2023-05-01": "po1", "a1|2026-10-01": "po1" } });

  it("die Sicherheitsmodule sind als BewachV-gebunden markiert, andere nicht", () => {
    const markiert = BRANCHENMODULE.filter((x) => x.bewachvFrist).map((x) => x.id).sort();
    expect(markiert).toEqual(["objektbericht", "revierkontrolle", "wachbuch"]);
    expect(BEWACHV_FRISTTYPEN).toEqual(["ereignis", "vertragsende", "beschaeftigungsende"]);
  });
  it("RET-002: geprüfte Regel ohne Fristtyp löscht das Wachbuch nicht, zählt es als zurückgehalten", () => {
    const regeln = { moduldaten: GEPRUEFT };
    const v = vorschau(m0(), HEUTE_T8, { regeln });
    expect(v.bewachvZurueckgehalten).toBe(1);
    expect(v.moduldatenZurueckgehalten).toBe(1);
    expect(v.pruefhinweis).toMatch(/BewachV-Fristtyp/);
    const r = raeumen(m0(), HEUTE_T8, { regeln });
    expect(r.mandant.wachbuch).toEqual(m0().wachbuch);
  });
  it("Gegenprobe: andere Moduldaten (postenPlan) werden unverändert nach Datum gelöscht", () => {
    const r = raeumen(m0(), HEUTE_T8, { regeln: { moduldaten: GEPRUEFT } });
    expect(r.mandant.postenPlan).toEqual({ "a1|2026-10-01": "po1" });
    expect(vorschau(m0(), HEUTE_T8, { regeln: { moduldaten: GEPRUEFT } }).moduldaten).toBe(1);
  });
  it("nicht berechenbare Fristtypen (Vertrags-/Beschäftigungsende) und unbekannte Werte halten ebenfalls zurück", () => {
    for (const typ of ["vertragsende", "beschaeftigungsende", "irgendwas", "", null]) {
      const r = raeumen(m0(), HEUTE_T8, { regeln: { moduldaten: { ...GEPRUEFT, bewachvFristtyp: typ } } });
      expect(r.mandant.wachbuch, String(typ)).toEqual(m0().wachbuch);
    }
  });
  it("M1: auch mit Fristtyp „ereignis“ und geprüfter Regel bleibt das Wachbuch liegen — kein Typ ist berechenbar", () => {
    expect(BEWACHV_FRISTTYPEN_BERECHENBAR).toEqual([]);
    const regeln = { moduldaten: { ...GEPRUEFT, bewachvFristtyp: "ereignis" } };
    const r = raeumen(m0(), HEUTE_T8, { regeln });
    expect(r.mandant.wachbuch).toEqual(m0().wachbuch);
    expect(vorschau(m0(), HEUTE_T8, { regeln }).bewachvZurueckgehalten).toBe(1);
  });
  it("M1, Januar-Fall: ein Eintrag vom Januar, nach Eintragstag längst fällig, bleibt liegen (Anknüpfung Jahresschluss)", () => {
    /* Eintrag 15.01.2024, heute 03.11.2026, Regel 24 Monate: Eintragstag + 24 Monate = 15.01.2026 (überschritten);
       eine Anknüpfung am Jahresschluss 31.12.2024 + N ist fachlich offen — gelöscht werden darf nichts. */
    const m = { ...m0(), wachbuch: { "w9|2024-01-15": { id: "w9", text: "Januar" } } };
    const regeln = { moduldaten: { ...GEPRUEFT, bewachvFristtyp: "ereignis" } };
    expect(raeumen(m, HEUTE_T8, { regeln }).mandant.wachbuch).toEqual(m.wachbuch);
    /* Gegenprobe: ohne BewachV-Markierung nähme die reine Datumsrechnung ihn mit. */
    const ohne = BRANCHENMODULE.map((x) => (x.bewachvFrist ? { ...x, bewachvFrist: false } : x));
    expect(raeumen(m, HEUTE_T8, { regeln, module: ohne }).mandant.wachbuch).toEqual({});
  });
  it("ungeprüfte Regel (Vorgabe): nichts gelöscht, allgemeiner Prüfhinweis", () => {
    const v = vorschau(m0(), HEUTE_T8);
    expect(v.moduldaten).toBe(0);
    expect(v.moduldatenZurueckgehalten).toBe(2);
    expect(v.bewachvZurueckgehalten).toBe(0);
    expect(v.pruefhinweis).toMatch(/nicht geprüft/);
    expect(raeumen(m0(), HEUTE_T8).mandant.wachbuch).toEqual(m0().wachbuch);
  });
});

describe("B-13 / S3: Datenschutz-Gates, 12 vorläufige Regeln, Art.-9-Freitext und Datumsprüfung", () => {
  it("hält alle 3 Datenschutz-Gates strikt geschlossen und alle 12 vorläufigen Regeln wirkungslos", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(wirksameRegeln(LOESCHREGELN, null, HEUTE)).toBe(LOESCHREGELN);

    const vorlaeufig = vorlaeufigeRegeln(LOESCHREGELN, HEUTE);
    /* OP09 W4-2: + vertragsAlarmStand, vertragsKommunikation, vorfallErstinformation (alle vorläufig; löschen nichts). */
    expect(vorlaeufig).toEqual([
      "abwesenheitsantraege", "aenderungsuebersicht", "antraegeZurueckgezogen", "aushaenge", "aushaengeOhneAblauf",
      "beauftragungen", "fehlerprotokoll", "inAppSicherungen", "interessenten", "korrekturabrechnungen",
      "loeschSperrmerker", "loeschVollzugsnachweis", "lohnunterlagen", "lokaleServerkopien", "mitteilungen",
      "moduldaten", "modulprotokoll", "notrufe", "objektberichte", "objektversionenAlt",
      "oeffentlicheDemo", "pilotbetrieb", "planerRueckgaengig", "qualifikationenAbgelaufen", "resticTaeglich",
      "resticWoechentlich", "restoreTemp", "rueckwegkopien", "schichttausch", "selbststartHerkunft",
      "spur", "supportOhneVertrag", "systembenachrichtigungen", "tarifversionen", "testanspruch",
      "testbetriebRegulaer", "uebergaben", "unterweisungen", "uploadNachweisE26", "uploadOriginalE26",
      "vertragsAlarmStand", "vertragsKommunikation", "vorfallErstinformation", "vorfallUntersuchung", "wachbuch",
      "wiedervorlagen", "wuensche", "zustellprotokoll",
    ]);
    for (const name of vorlaeufig) expect(regelStatus(LOESCHREGELN[name], HEUTE), name).toBe("vorlaeufig");

    const m = betrieb({
      abwesenheiten: [],
      abweichungen: {},
      erfassung: {},
      einstempeln: {},
      aenderungen: [],
      personen: [],
      planerRueckgaengig: [{ id: `pu-${"c".repeat(32)}`, ym: "2024-01", daten: {} }],
      uebergaben: [{ id: "u-alt", datum: "2022-01-01", text: "Synthetische Übergabe" }],
      dienstbuch: [{ id: "d-alt", datum: "2022-01-02", text: "Synthetischer Eintrag" }],
      istEingefroren: { "p1|2022-01": { std: 8 } },
      monatsabschluss: { "2022-01": { abgeschlossen: true, lohnexportiert: true } },
    });
    const gesperrt = gesperrteArten(LOESCHREGELN, HEUTE);
    const v = vorschau(m, HEUTE, { gesperrt });
    expect(v.gesamt).toBe(0);
    expect(v.planerRueckgaengig).toBe(0);
    expect(v.uebergaben).toBe(0);
    expect(v.uebergabenZurueckgehalten).toBe(2);
    expect(v.lohnunterlagenZurueckgehalten).toBe(1);
    expect(v.pruefhinweis).toContain("AUFB-UEBERGABE-01");
    expect(berichtstext(v)).toContain("AUFB-UEBERGABE-01");
    expect(berichtstext(v)).not.toBe("Nichts fällig — alle Fristen eingehalten.");

    const r = raeumen(m, HEUTE, { gesperrt });
    expect(r.mandant.planerRueckgaengig).toEqual(m.planerRueckgaengig);
    expect(r.mandant.uebergaben).toEqual(m.uebergaben);
    expect(r.mandant.dienstbuch).toEqual(m.dienstbuch);
    expect(r.mandant.istEingefroren).toEqual(m.istEingefroren);
  });

  it("zählt und entfernt abgelaufenes grund auch dann, wenn notiz nur Leerzeichen enthält", () => {
    const m = {
      id: "m-grund",
      personen: [],
      abwesenheiten: [
        { id: "a-ws", personId: "p1", art: "krank", von: "2026-01-05", bis: "2026-01-06", notiz: "   ", grund: "Synthetische Diagnose" },
        { id: "a-leer", personId: "p1", art: "krank", von: "2026-01-05", bis: "2026-01-06", notiz: "   ", grund: "  " },
      ],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };
    const v = vorschau(m, HEUTE);
    expect(v.gruende).toBe(1);
    const { mandant } = raeumen(m, HEUTE);
    const ws = mandant.abwesenheiten.find((a) => a.id === "a-ws");
    const leer = mandant.abwesenheiten.find((a) => a.id === "a-leer");
    expect(ws).toMatchObject({ notiz: "", grund: "", grundGeloescht: HEUTE });
    expect(leer.grundGeloescht).toBeUndefined();
  });

  it("weist ungültige Übergabe-/Dienstbuchdaten fail-closed ab und meldet vorläufige Rückhaltung im Berichtstext", () => {
    const geprueft = {
      ...UEBERGABEN_AUFBEWAHRUNG,
      pruefstatus: "geprueft",
      quelle: "Testquelle (synthetisch)",
      fundstelle: "§ 0",
      fassung: "1",
      gueltigAb: "2026-01-01",
      geprueftAm: "2026-08-01T00:00:00.000Z",
    };
    const m = {
      id: "m-ueb",
      personen: [],
      uebergaben: [
        { id: "u-ok", datum: "2023-05-10", text: "gültig alt" },
        { id: "u-kaputt1", datum: "2023-99-99", text: "ungültig" },
        { id: "u-kaputt2", datum: "2023-02-31", text: "ungültig" },
        { id: "u-suffix", datum: "2023-01-01abc", text: "ungültig" },
        { id: "u-ts", datum: "2023-05-10T08:30:00.000Z", text: "Zeitstempel alt" },
      ],
      dienstbuch: [{ id: "d-jung", datum: "2026-08-01", text: "jung" }],
    };
    const vVorl = vorschau(m, HEUTE);
    expect(vVorl.uebergaben).toBe(0);
    expect(vVorl.uebergabenZurueckgehalten).toBe(2);
    expect(vVorl.pruefhinweis).toContain("AUFB-UEBERGABE-01");
    expect(berichtstext(vVorl)).toContain("AUFB-UEBERGABE-01");
    expect(raeumen(m, HEUTE).mandant.uebergaben).toHaveLength(5);

    const vGepr = vorschau(m, HEUTE, { regeln: { uebergaben: geprueft } });
    expect(vGepr.uebergaben).toBe(2);
    expect(raeumen(m, HEUTE, { regeln: { uebergaben: geprueft } }).mandant.uebergaben.map((e) => e.id))
      .toEqual(["u-kaputt1", "u-kaputt2", "u-suffix"]);
  });

  it("S3: loeschlaufSperre formuliert gesperrte Standort-Ergebnisse als fällig statt bereits entfernt", () => {
    const m = {
      id: "m-s3",
      personen: [],
      einstempeln: {
        "p1|2026-04-01": { start: "06:00", ende: "14:00", quelle: "app", ortStart: "Werk", geprueftStart: true, innerhalbStart: true },
      },
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };
    const plan = vorschau(m, HEUTE);
    const geraeumt = raeumen(m, HEUTE).mandant;
    expect(plan.standort).toBe(1);
    expect(berichtstext(plan, { faellig: true })).toBe("1 Standort-Ergebnis zu entfernen.");

    /* Fehlender Bericht → automatisch mit { faellig: true }. */
    const spOhneBericht = loeschlaufSperre(m, geraeumt, HEUTE, plan, undefined);
    expect(spOhneBericht).not.toBeNull();
    expect(spOhneBericht.bericht).toContain("1 Standort-Ergebnis zu entfernen.");
    expect(spOhneBericht.bericht).not.toContain("1 Standort-Ergebnis entfernt");
    expect(spOhneBericht.warnung).toContain("Stempel-Unveränderlichkeit");

    /* Ausdrückliches faellig: true überschreibt ebenfalls auf fällige Formulierung. */
    const spFaelligOpt = loeschlaufSperre(m, geraeumt, HEUTE, plan, berichtstext(plan), { faellig: true });
    expect(spFaelligOpt.bericht).toContain("1 Standort-Ergebnis zu entfernen.");

    /* Ausdrücklich übergebener eigener Bericht wird NICHT still verworfen. */
    const spEigen = loeschlaufSperre(m, geraeumt, HEUTE, plan, "Eigener Berichtstext.");
    expect(spEigen.bericht).toContain("Eigener Berichtstext.");
    expect(spEigen.bericht).not.toContain("1 Standort-Ergebnis zu entfernen.");

    /* Fallback ohne plan.personen nutzt den übergebenen Bericht. */
    const spFallback = loeschlaufSperre(m, geraeumt, HEUTE, { stichtage: plan.stichtage }, "Fallback-Bericht.");
    expect(spFallback.bericht).toContain("Fallback-Bericht.");

    /* Kettenzweig (kette.roh): abgeschlossener Monat sperrt ohne Stempeländerung. */
    const mKette = {
      id: "m-s3-kette",
      personen: [{ id: "p1", vorname: "A", nachname: "B", austritt: "2020-01-15" }],
      monatsabschluss: { "2020-01": { abgeschlossen: true, am: "2020-02-01T08:00:00.000Z", wer: "l1", lohnexportiert: true } },
      istEingefroren: { "p1|2020-01": { d: "F", std: 7.5, e: 1, nm: ["p1", "B", "A"] } },
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    };
    const planKette = vorschau(mKette, HEUTE);
    const spKette = loeschlaufSperre(mKette, raeumen(mKette, HEUTE).mandant, HEUTE, planKette, undefined, { roh: mKette });
    expect(spKette).not.toBeNull();
    expect(spKette.gesperrt).toBe(1);
    expect(spKette.bericht).toContain("MONAT_ABGESCHLOSSEN");
    expect(spKette.bericht).toContain("zu anonymisieren");
    expect(spKette.bericht).not.toContain("anonymisiert.");
  });
});
