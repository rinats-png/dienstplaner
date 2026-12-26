/* ==========================================================================
   WAS DER BETREIBER SCHREIBEN DARF

   Er durfte gar nichts. `schreibumfang("betreiber")` fiel auf
   SCHREIBEN_NEIN durch, und `zusammenfuehren` gab daraufhin null zurück —
   jede Änderung aus der Betreiberkonsole endete in „Diese Änderung ist mit
   deiner Rolle nicht zulässig". Tarif ändern, Status setzen, Rechnung
   stellen, Mandant anlegen: alles abgewiesen. Aufgefallen ist es erst, als
   der erste Betreiberzugang tatsächlich benutzt wurde.

   Die Gegenrichtung ist genauso wichtig und der Grund, warum er nicht
   einfach SCHREIBEN_VOLL bekommt: Wer Software verkauft, hat in den
   Dienstplänen und Personalakten seiner Kunden nichts zu suchen. Was hier
   geprüft wird, ist beides — dass das Kaufmännische durchgeht und dass das
   Betriebliche hängen bleibt, auch wenn die Oberfläche es mitschickt.
   ========================================================================== */

import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect } from "vitest";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { schreibumfang, zusammenfuehren, SCHREIBEN_BETREIBER, SCHREIBEN_NEIN }
  from "../server/lib/rechte.mjs";

const SITZUNG = { rolle: "betreiber" };

const betrieb = (zusatz = {}) => ({
  id: "m1", name: "Nordwacht", branche: "sicherheit",
  status: "test", tarif: "basis", rabattGrund: 0,
  personen: [{ id: "p1", vorname: "Ines", nachname: "Roth", rolle: "leitung",
    wochenstunden: 40, anschrift: "Hafenstraße 14" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  abweichungen: { "p1|2026-08-03": "F" },
  abwesenheiten: [{ id: "a1", personId: "p1", art: "krank", von: "2026-08-01",
    bis: "2026-08-03", notiz: "Grippe" }],
  zyklus: { wochen: 4, tage: ["F", "F", "-", "-"] },
  ...zusatz,
});

const bestand = (zusatz = {}) => ({
  version: 8, stand: 3,
  betreiber: { firma: "CENTRIC Software", steuersatz: 19 },
  tarife: [{ id: "basis", jeStandort: 89 }],
  rechnungen: [],
  mandanten: [betrieb()],
  ...zusatz,
});

describe("Schreibumfang", () => {
  it("der Betreiber hat einen eigenen Umfang", () => {
    expect(schreibumfang("betreiber")).toBe(SCHREIBEN_BETREIBER);
  });
  it("eine unbekannte Rolle weiterhin keinen", () => {
    expect(schreibumfang("hausmeister")).toBe(SCHREIBEN_NEIN);
    /* Auch ohne Rolle: Die Vorgabe „kunde" setzt zusammenfuehren, nicht
       diese Funktion. Wer sie einzeln aufruft, bekommt kein Recht
       geschenkt. */
    expect(schreibumfang(undefined)).toBe(SCHREIBEN_NEIN);
  });
});

describe("Kaufmännisches geht durch", () => {
  it("Tarif, Status und Stichtag", () => {
    /* W62 (Nacharbeit W59 Nr. 2): ein Tarifwechsel ist eine neue Buchung und geht nur unter der aktuellen Preisversion — der Vertrag steht deshalb unter ihr. */
    const alt = bestand({ mandanten: [betrieb({ preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] })] });
    const neu = bestand({ mandanten: [betrieb({ status: "aktiv", tarif: "pro",
      stichtag: "2026-12-31" })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].status).toBe("aktiv");
    expect(e.mandanten[0].tarif).toBe("pro");
    expect(e.mandanten[0].stichtag).toBe("2026-12-31");
  });

  it("Sonderpreis, kostenlose Zeit und Aussetzung", () => {
    const alt = bestand();
    const neu = bestand({ mandanten: [betrieb({ preisgestaltung: {
      sonderpreis: { betrag: 420, bezeichnung: "Rahmenvertrag" },
      freiBis: "2026-09-30",
      aussetzungen: [{ von: "2026-11", bis: "2027-01", grund: "Umbau" }] } })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].preisgestaltung.sonderpreis.betrag).toBe(420);
    expect(e.mandanten[0].preisgestaltung.freiBis).toBe("2026-09-30");
    expect(e.mandanten[0].preisgestaltung.aussetzungen).toHaveLength(1);
  });

  it("die eigenen Felder des Betreibers", () => {
    const alt = bestand();
    const neu = bestand({
      tarife: [{ id: "basis", jeStandort: 99 }],
      rechnungen: [{ nummer: "202608-M1", brutto: 105.91 }],
      betreiber: { firma: "CENTRIC Software", steuersatz: 19, zahlungsziel: 30 },
    });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.tarife[0].jeStandort).toBe(99);
    expect(e.rechnungen).toHaveLength(1);
    expect(e.betreiber.zahlungsziel).toBe(30);
  });

  it("ein neuer Mandant wird vollständig übernommen", () => {
    const alt = bestand();
    const frisch = { ...betrieb(), id: "m2", name: "Lindenhof" };
    const neu = bestand({ mandanten: [betrieb(), frisch] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten).toHaveLength(2);
    expect(e.mandanten[1].name).toBe("Lindenhof");
    /* Er kommt aus der Konsole und hat noch keinen Inhalt, den man vor
       seinem eigenen Erzeuger schützen müsste. */
    expect(e.mandanten[1].personen).toHaveLength(1);
  });

  it("ein entfernter Mandant verschwindet", () => {
    const alt = bestand({ mandanten: [betrieb(), { ...betrieb(), id: "m2" }] });
    const neu = bestand({ mandanten: [betrieb()] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten).toHaveLength(1);
    expect(e.mandanten[0].id).toBe("m1");
  });
});

describe("Betriebliches bleibt liegen", () => {
  /* Der Kern. Die Oberfläche des Betreibers schickt den ganzen Bestand
     zurück — was sie versehentlich verändert, darf nicht ankommen. */

  it("Personal bleibt unberührt", () => {
    const alt = bestand();
    const neu = bestand({ mandanten: [betrieb({
      personen: [{ id: "p1", vorname: "Ines", nachname: "Roth", rolle: "mitarbeiter",
        wochenstunden: 12, anschrift: "Woanders 1" },
      { id: "p9", vorname: "Erfunden", nachname: "Person", rolle: "leitung" }] })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].personen).toHaveLength(1);
    expect(e.mandanten[0].personen[0].rolle).toBe("leitung");
    expect(e.mandanten[0].personen[0].wochenstunden).toBe(40);
    expect(e.mandanten[0].personen[0].anschrift).toBe("Hafenstraße 14");
  });

  it("Schichtzuweisungen bleiben unberührt", () => {
    const alt = bestand();
    const neu = bestand({ mandanten: [betrieb({ abweichungen: {} })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].abweichungen).toEqual({ "p1|2026-08-03": "F" });
  });

  it("Abwesenheiten samt Grund bleiben unberührt", () => {
    const alt = bestand();
    const neu = bestand({ mandanten: [betrieb({ abwesenheiten: [] })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].abwesenheiten).toHaveLength(1);
    expect(e.mandanten[0].abwesenheiten[0].notiz).toBe("Grippe");
  });

  it("Dienstarten und Schichtfolge bleiben unberührt", () => {
    const alt = bestand();
    const neu = bestand({ mandanten: [betrieb({
      dienstarten: [{ id: "F", name: "Umbenannt", start: "05:00", ende: "13:00" }],
      zyklus: { wochen: 1, tage: ["-"] } })] });
    const e = zusammenfuehren(alt, neu, SITZUNG);
    expect(e.mandanten[0].dienstarten[0].name).toBe("Früh");
    expect(e.mandanten[0].dienstarten[0].start).toBe("06:00");
    expect(e.mandanten[0].zyklus.wochen).toBe(4);
  });
});

/* ==========================================================================
   Und die Gegenprobe: Was kann der Mandant, den der Betreiber anlegt?

   Ein neu angelegter Betrieb liegt im selben Raum wie die übrigen und wie
   die Betreiberdaten. Wenn seine Leitung dort nicht arbeiten kann, ist das
   Anlegen sinnlos — und wenn sie zu viel kann, ist es gefährlich.
   ========================================================================== */

/* Sitzungen finden ihren Betrieb über den Index im Bestand (sitzung.betrieb).
   m2 steht an Stelle 1 — bis Oktober 2026 fehlte der Index hier, der Server
   ordnete die Sitzung deshalb m1 zu, und der Test lief nur, weil der
   Schreibweg damals jeden mitgeschickten Betrieb übernahm. */
const LEITUNG = { rolle: "leitung", betrieb: 1, person: "p1" };

/* Was die Leitung von m2 ausgeliefert bekommt: ihren eigenen Betrieb, die
   Betreiberangaben für die Rechnungsansicht — aber nicht die Betriebe der
   anderen. Genau so schickt sie es zurück. */
const sichtLeitung = (zusatz = {}) => ({
  version: 8, stand: 3,
  betreiber: { firma: "CENTRIC Software", steuersatz: 19 },
  tarife: [{ id: "basis", jeStandort: 89 }],
  rechnungen: [],
  mandanten: [{ ...betrieb(), id: "m2", name: "Lindenhof" }],
  ...zusatz,
});

describe("Der frisch angelegte Mandant kann arbeiten", () => {
  const gespeichert = bestand({
    mandanten: [betrieb(), { ...betrieb(), id: "m2", name: "Lindenhof" }],
  });

  it("Personal anlegen und Dienste zuweisen geht", () => {
    const geschickt = sichtLeitung({ mandanten: [{ ...betrieb(), id: "m2",
      name: "Lindenhof",
      personen: [...betrieb().personen, { id: "p2", vorname: "Neu", nachname: "Kraft",
        rolle: "mitarbeiter", wochenstunden: 30 }],
      abweichungen: { "p1|2026-08-03": "F", "p2|2026-08-04": "F" } }] });
    const e = zusammenfuehren(gespeichert, geschickt, LEITUNG);
    const m2 = e.mandanten.find((m) => m.id === "m2");
    expect(m2.personen).toHaveLength(2);
    expect(m2.abweichungen["p2|2026-08-04"]).toBe("F");
  });

  it("der fremde Betrieb bleibt unangetastet", () => {
    /* m1 war in der Antwort gar nicht enthalten. Käme er nicht zurück,
       hätte das erste Speichern eines Kunden alle übrigen gelöscht. */
    const e = zusammenfuehren(gespeichert, sichtLeitung(), LEITUNG);
    const m1 = e.mandanten.find((m) => m.id === "m1");
    expect(m1).toBeTruthy();
    expect(m1.name).toBe("Nordwacht");
    expect(m1.personen).toHaveLength(1);
  });

  it("die Betreiberdaten bleiben erhalten", () => {
    const ohne = sichtLeitung();
    delete ohne.tarife; delete ohne.rechnungen;   // wie bei Rollen ohne billing.view
    const e = zusammenfuehren(gespeichert, ohne, LEITUNG);
    expect(e.tarife[0].jeStandort).toBe(89);
    expect(e.rechnungen).toEqual([]);
  });

  it("aber am eigenen Vertrag ändert sie nichts", () => {
    /* Der Versuch, sich selbst kostenlos zu stellen. Die Leitung sieht
       diese Felder — schreiben darf sie sie nicht. */
    const geschickt = sichtLeitung({ mandanten: [{ ...betrieb(), id: "m2",
      name: "Lindenhof", status: "test", tarif: "enterprise", rabattGrund: 0.5,
      stichtag: "2099-12-31",
      preisgestaltung: { sonderpreis: { betrag: 0, bezeichnung: "geschenkt" },
        freiBis: "2099-12-31" } }] });
    const e = zusammenfuehren(gespeichert, geschickt, LEITUNG);
    const m2 = e.mandanten.find((m) => m.id === "m2");
    expect(m2.status).toBe("test");          // war schon so — unverändert
    expect(m2.tarif).toBe("basis");          // Aufstieg abgewiesen
    expect(m2.rabattGrund).toBe(0);
    expect(m2.stichtag).toBeUndefined();
    expect(m2.preisgestaltung).toBeUndefined();
    /* Der Name darf sie ändern — der kostet nichts. */
    expect(m2.name).toBe("Lindenhof");
  });

  it("und der Betreiber ändert ihn sehr wohl", () => {
    const vomBetreiber = bestand({ mandanten: [betrieb(),
      { ...betrieb(), id: "m2", name: "Lindenhof", tarif: "enterprise",
        preisgestaltung: { freiBis: "2026-12-31" } }] });
    /* W62 (Nacharbeit W59 Nr. 2): ein Tarifwechsel ist eine neue Buchung und geht nur unter der aktuellen Preisversion — der Vertrag steht deshalb unter ihr. */
    const aktuell = { ...gespeichert, mandanten: gespeichert.mandanten.map((m) => (m.id === "m2"
      ? { ...m, preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] } : m)) };
    const e = zusammenfuehren(aktuell, vomBetreiber, SITZUNG);
    const m2 = e.mandanten.find((m) => m.id === "m2");
    expect(m2.tarif).toBe("enterprise");
    expect(m2.preisgestaltung.freiBis).toBe("2026-12-31");
  });
});

/* ==========================================================================
   Rollenvergabe über den Schreibweg

   Die Auswahlliste in der Oberfläche zeigt nur erlaubte Rollen. Das ist
   Bedienkomfort. Hier wird geprüft, was passiert, wenn jemand die Anfrage
   selbst stellt — der Weg, auf dem eine Planung sich zur Leitung machen
   würde.
   ========================================================================== */

describe("Rollenwechsel beim Speichern", () => {
  const mitPersonal = (personen) => ({
    version: 8, stand: 3, mandanten: [{ ...betrieb(), id: "m2", personen }],
  });
  const PERSONAL = [
    { id: "p1", rolle: "leitung" },
    { id: "p2", rolle: "planer" },
    { id: "p3", rolle: "mitarbeiter" },
  ];
  const PLANUNG = { rolle: "planer", mandantId: "m2", person: "p2" };
  const LEIT = { rolle: "leitung", mandantId: "m2", person: "p1" };

  it("die Planung befördert zur Schichtverantwortung", () => {
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p3" ? { ...p, rolle: "subplaner" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, PLANUNG);
    expect(e.verweigert).toBeUndefined();
    expect(e.mandanten[0].personen.find((p) => p.id === "p3").rolle).toBe("subplaner");
  });

  it("aber nicht zur Planung", () => {
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p3" ? { ...p, rolle: "planer" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, PLANUNG);
    expect(e.verweigert).toMatch(/unterhalb/);
  });

  it("und setzt die Leitung nicht herab", () => {
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p1" ? { ...p, rolle: "mitarbeiter" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, PLANUNG);
    expect(e.verweigert).toBeTruthy();
  });

  it("die Leitung befördert zur Planung", () => {
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p3" ? { ...p, rolle: "planer" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, LEIT);
    expect(e.verweigert).toBeUndefined();
  });

  it("ernennt aber keine zweite Leitung", () => {
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p2" ? { ...p, rolle: "leitung" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, LEIT);
    expect(e.verweigert).toBeTruthy();
  });

  it("ein Zugang mit generischer Kundenrolle zählt als Leitung", () => {
    /* Sonst wäre er die offene Hintertür: derselbe Schreibumfang, aber
       ohne Vergabegrenze. */
    const neu = mitPersonal(PERSONAL.map((p) => (p.id === "p2" ? { ...p, rolle: "leitung" } : p)));
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, { rolle: "kunde", mandantId: "m2" });
    expect(e.verweigert).toBeTruthy();
  });

  it("der leere Betrieb legt seine erste Leitung an — nur im Bestandsbetrieb bei ausgeschaltetem Schalter", () => {
    /* Der Selbststart. Beim ersten Anmelden hat der Betrieb niemanden, und
       die Anwendung legte die Person an, die den Code in der Hand hält —
       mit dessen Rolle. Seit A-3 (E-D2, server/lib/erstleitung.mjs) legt die
       erste Leitung der Server bei der Erstanmeldung an; die Ausnahme gilt
       nur noch, wenn daten.mjs die Sitzung als Bestandsbetrieb vermerkt
       (`ersteinrichtungAltweg`: weder Regime- noch Erstanmeldemarke,
       CENTRIC_ERSTLEITUNG_STRENG aus). Ohne den Vermerk gilt der Rang. */
    const leer = mitPersonal([]);
    const erste = mitPersonal([{ id: "p1", rolle: "leitung" }]);
    const e = zusammenfuehren(leer, erste, { ...LEIT, ersteinrichtungAltweg: true });
    expect(e.verweigert).toBeUndefined();
    expect(e.mandanten[0].personen[0].rolle).toBe("leitung");
    expect(zusammenfuehren(mitPersonal([]), mitPersonal([{ id: "p1", rolle: "leitung" }]), LEIT).verweigert).toBeTruthy();
  });

  it("aber die zweite nicht mehr", () => {
    const eine = mitPersonal([{ id: "p1", rolle: "leitung" }]);
    const zwei = mitPersonal([{ id: "p1", rolle: "leitung" }, { id: "p2", rolle: "leitung" }]);
    expect(zusammenfuehren(eine, zwei, LEIT).verweigert).toBeTruthy();
  });

  it("wer nichts an Rollen ändert, wird nicht behindert", () => {
    const neu = mitPersonal(PERSONAL);
    neu.mandanten[0].abweichungen = { "p3|2026-08-09": "F" };
    const e = zusammenfuehren(mitPersonal(PERSONAL), neu, PLANUNG);
    expect(e.verweigert).toBeUndefined();
    expect(e.mandanten[0].abweichungen["p3|2026-08-09"]).toBe("F");
  });
});

describe("Randfälle", () => {
  it("ohne gespeicherten Stand wird über diesen Weg nichts angelegt", () => {
    /* Einen leeren Raum richtet seit Oktober 2026 /api/bestand-anlegen ein,
       mit Gestaltprüfung (erstbefuellung.mjs). Vorher nahm dieser Weg den
       übermittelten Bestand ungeprüft als ersten Stand. */
    expect(zusammenfuehren(null, bestand(), SITZUNG).verweigert).toBeTruthy();
  });

  it("ohne übermittelten Stand wird nichts geschrieben", () => {
    expect(zusammenfuehren(bestand(), null, SITZUNG)).toBe(null);
  });

  it("fehlt die Mandantenliste, bleibt keine übrig", () => {
    /* Bewusst so: Eine Oberfläche, die keine Mandanten schickt, hat sie
       gelöscht. Das ist in der Konsole eine mögliche Handlung. */
    const e = zusammenfuehren(bestand(), { stand: 4 }, SITZUNG);
    expect(e.mandanten).toEqual([]);
    expect(e.stand).toBe(4);
  });
});
