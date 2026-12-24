/* ==========================================================================
   G9 — Nichts verkaufen, was nicht abgenommen und freigegeben ist (WP-19.0b)

   Betreiberentscheidung G9 (2026-11-03): Die Zielpreise bleiben (79/89/129/59),
   aber ein Branchenpaket ist erst regulär buchbar und abrechenbar, wenn der
   angebotene Funktionsumfang tatsächlich verfügbar und technisch abgenommen
   ist. Fünf Paketzustände:
     1 geplant · 2 technisch implementiert · 3 getestet und abgenommen ·
     4 für Kunden freigegeben · 5 buchbar und abrechenbar.
   Nur Zustand 5 darf beworben, gewählt, gebucht und berechnet werden.
   Ausdrücklich erlaubt: kostenloser Pilot (Betriebsmerkmal, nur Betreiber).

   G10: ein bereits gebuchtes Paket wird nie gelöscht; ein Bestandsbetrieb
   verliert keine bestehende Funktion. Preisliste (src/preisgestaltung.js) und
   Paketpreise bleiben unberührt. Zahlung/Checkout ist ausgenommen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { appQuelle } from "./app-quelle.js";
import { STUFEN, stufeVon, PAKETE, paketkosten, preisFuer, paketeAngebot, buchbareAuswahl,
  paketNutzbar, merkmalNutzbar, paketZustand, paketBuchbar, paketAnzeige, pilotAktiv } from "../src/stufen.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE_ROH, inVorbereitungModule } from "../server/lib/paketliste.mjs";
import { PAKET_MERKMALE, PAKET_FREIGABEN, PAKET_ZUSTAENDE, paketFuerNeubuchung, merkmaleInVorbereitung,
  pruefePaketFreigaben } from "../server/lib/paketstand.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { BRANCHEN } from "../server/lib/branchen.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
const PAKET_IDS = ["sicherheit", "pflege", "klinik", "industrie"];
const BE12_Z3_IDS = ["ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"];
/* PREISARCHITEKTUR 2027 + BE-12 (2026-12-24, server/lib/preise.mjs): 4 Z5 + 4 Z3 aktive Branchenpakete. */
const ZIELPREISE = {
  sicherheit: 99, pflege: 49, klinik: 149, industrie: 99,
  ambulante_pflege: 49, logistik: 99, werk_objektschutz: 99, komplexe_wechselschicht: 99,
};

/** Fixture: alle zwölf Module „geplant“ (Registry-Stand vor der Betreiberentscheidung 2026-12-02; alle Pakete Zustand 1). */
const GEPLANT = BRANCHENMODULE.map((m) => { const { abnahme, ...rest } = m; return { ...rest, status: "geplant" }; });
/** Registry, in der die Module der genannten Pakete (oder die genannten Module) so weit sind; Ausgangslage: alles „geplant“. */
const lage = ({ impl = [], abgenommen = [] } = {}) => GEPLANT.map((m) => {
  if (m.pakete.some((p) => abgenommen.includes(p))) return { ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true };
  if (m.pakete.some((p) => impl.includes(p))) return { ...m, status: "vorlaeufig" };   // ohne Abnahmenachweis
  return m;
});
const FG = (stufe) => ({ stufe, datum: "2026-12-15", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md" });
/** Die fünf Zustände für ein Paket: [Registry-Lage, Freigaben, erwarteter Zustand]. */
const ZUSTAND = (id) => ({
  1: [lage(), {}],
  2: [lage({ impl: [id] }), {}],
  3: [lage({ abgenommen: [id] }), {}],
  4: [lage({ abgenommen: [id] }), { [id]: FG("kunden") }],
  5: [lage({ abgenommen: [id] }), { [id]: FG("buchbar") }],
});

describe("Zustandsmodell: fünf getrennte Paketzustände aus Registry und Betreiberfreigabe", () => {
  it("heute (2026-12-19: alle 4 Branchenpakete Zustand 5; alle zwölf Module vorläufig aktiviert)", () => {
    expect(BRANCHENMODULE.length).toBe(16);
    expect(BRANCHENMODULE.every((m) => m.status === "vorlaeufig" && m.abnahme)).toBe(true);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["industrie", "klinik", "pflege", "sicherheit"]);
    for (const id of PAKET_IDS) {
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketZustand(id, BRANCHENMODULE, {}), `${id} bei {}`).toBe(3);
      expect(paketBuchbar(id, BRANCHENMODULE, {}), `${id} buchbar bei {}`).toBe(false);
    }
  });

  it("Fixture: sind alle zwölf Module „geplant“ (Stand vor 2026-12-02), stehen alle vier Pakete auf Zustand 1", () => {
    expect(GEPLANT.length).toBe(16);
    expect(GEPLANT.every((m) => m.status === "geplant")).toBe(true);
    for (const id of PAKET_IDS) expect(paketZustand(id, GEPLANT, {}), id).toBe(1);
    /* E-6 E6-2 (Koordinatorentscheidung 2026-12-03): Zustand 3 täuscht keine fachliche Abnahme vor. */
    expect(Object.values(PAKET_ZUSTAENDE)).toEqual(["geplant", "technisch implementiert",
      "technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen", "für Kunden freigegeben", "buchbar und abrechenbar"]);
  });

  it("jedes Paket durchläuft 1–5 genau in dieser Reihenfolge", () => {
    for (const id of PAKET_IDS) for (const z of [1, 2, 3, 4, 5]) {
      const [liste, freigaben] = ZUSTAND(id)[z];
      expect(paketZustand(id, liste, freigaben), `${id} → ${z}`).toBe(z);
      expect(paketBuchbar(id, liste, freigaben)).toBe(z === 5);
    }
  });

  it("eine Freigabe hebt ein Paket nie über seinen Registry-Zustand", () => {
    for (const id of PAKET_IDS) {
      expect(paketZustand(id, lage(), { [id]: FG("buchbar") })).toBe(1);
      expect(paketZustand(id, lage({ impl: [id] }), { [id]: FG("buchbar") })).toBe(2);
    }
    expect(pruefePaketFreigaben({ industrie: FG("buchbar") }, GEPLANT)).toEqual([expect.stringMatching(/über dem Registry-Zustand/)]);
    expect(pruefePaketFreigaben({ industrie: FG("buchbar") })).toEqual([]);   // echte Registry: Zustand 3, Freigabe zulässig
    expect(pruefePaketFreigaben({ industrie: FG("buchbar") }, lage({ abgenommen: ["industrie"] }))).toEqual([]);
  });

  it("eine unvollständige Freigabe (ohne Datum, Person oder Nachweis) zählt nicht", () => {
    const liste = lage({ abgenommen: ["industrie"] });
    for (const kaputt of [{ ...FG("buchbar"), datum: "" }, { ...FG("buchbar"), von: " " },
      { ...FG("buchbar"), nachweis: undefined }, { ...FG("buchbar"), stufe: "alle" }, "buchbar", true])
      expect(paketZustand("industrie", liste, { industrie: kaputt })).toBe(3);
  });

  it("die Merkmale der Pakete in stufen.js sind die der Paketstand-Liste; Merkmalsstand je Merkmal", () => {
    for (const p of PAKETE) expect([...p.merkmale], p.id).toEqual([...PAKET_MERKMALE[p.id]]);
    // echte Registry (alle Module vorläufig aktiviert): alles nutzbar
    expect(paketNutzbar("industrie")).toBe(true);
    expect(merkmaleInVorbereitung("industrie")).toEqual([]);
    expect(merkmalNutzbar("geofence")).toBe(true);
    expect(merkmalNutzbar("wachbuch")).toBe(true);
    // Fixture (alle Module „geplant“)
    expect(paketNutzbar("industrie", GEPLANT)).toBe(false);
    expect(merkmaleInVorbereitung("industrie", GEPLANT)).toEqual(["anlagen", "maschinenqual", "kontimodelle"]);
    expect(merkmalNutzbar("geofence", GEPLANT)).toBe(true);
    expect(merkmalNutzbar("wachbuch", GEPLANT)).toBe(false);
  });

  it("die Zielpreise bleiben unverändert (keine Preissenkung)", () => {
    expect(Object.fromEntries(PAKETE.filter((p) => !p.pflicht).map((p) => [p.id, p.aufpreis]))).toEqual(ZIELPREISE);
  });
});

describe("Preis > 0 € nur in Zustand 5 — Rechner und Summen", () => {
  it("alle Stufen, alle Pakete, alle Zustände: Preis genau dann, wenn Zustand 5", () => {
    for (const id of PAKET_IDS) for (const z of [1, 2, 3, 4, 5]) {
      const [liste, freigaben] = ZUSTAND(id)[z];
      for (const s of STUFEN) {
        if (s.id === "individual") continue; // Individual: Preis auf Anfrage
        const mit = preisFuer(stufeVon(s.id), 1, [10], [id], liste, freigaben);
        const ohne = preisFuer(stufeVon(s.id), 1, [10], [], liste, freigaben);
        const erwartet = z !== 5 ? 0 : (!s.paketeFrei ? ZIELPREISE[id] : (id === "klinik" ? ZIELPREISE[id] - 99 : 0));
        expect(mit.summePakete, `${id} ${z} ${s.id}`).toBe(erwartet);
        expect(mit.gesamt - ohne.gesamt, `${id} ${z} ${s.id}`).toBeCloseTo(erwartet, 5);
      }
      const a = paketeAngebot(liste, freigaben).find((p) => p.id === id);
      expect(a.buchbar).toBe(z === 5);
      expect(a.aufpreis).toBe(z === 5 ? ZIELPREISE[id] : null);
      expect(buchbareAuswahl([id], liste, freigaben)).toEqual(z === 5 ? [id] : []);
    }
  });

  it("Rechner heute (alle 4 Pakete Z5) und isolierte Gegenprobe mit {} (kein Paket wählbar)", () => {
    for (const a of paketeAngebot(BRANCHENMODULE, {})) expect(a, `${a.id} bei {}`).toMatchObject({ buchbar: false, aufpreis: null, zustand: 3 });
    for (const a of paketeAngebot()) {
      if (BE12_Z3_IDS.includes(a.id)) {
        expect(a, a.id).toMatchObject({ buchbar: false, aufpreis: null, zustand: 3 });
      } else {
        expect(a, a.id).toMatchObject({ buchbar: true, aufpreis: ZIELPREISE[a.id], zustand: 5 });
      }
    }
    for (const a of paketeAngebot(GEPLANT)) expect(a, a.id).toMatchObject({ buchbar: false, aufpreis: null, zustand: 1 });
    expect(buchbareAuswahl(["industrie", "pflege", "klinik", "sicherheit", "kern", "x"], BRANCHENMODULE, {})).toEqual([]);
    expect(buchbareAuswahl(["industrie", "pflege", "klinik", "sicherheit", "kern", "x"])).toEqual(["industrie", "pflege", "klinik", "sicherheit"]);
    for (const s of STUFEN) {
      if (s.id === "individual") continue;
      const mit = preisFuer(s, 1, [10], PAKET_IDS, BRANCHENMODULE, {});
      expect(mit.summePakete).toBe(0);
      expect(mit.gesamt).toBe(preisFuer(s, 1, [10], [], BRANCHENMODULE, {}).gesamt);
    }
  });

  it("Zustand 5 rechnet den Rechenweg weiter: teuerste frei in Enterprise, kein Platz für Unfertiges", () => {
    const liste = lage({ abgenommen: ["pflege", "klinik"] });
    const fg = { pflege: FG("buchbar"), klinik: FG("buchbar") };
    const k = paketkosten(["industrie", "pflege", "klinik"], 2, liste, fg, false, undefined, "2026-12-19");
    /* P-4: Pflege ist in der berechneten Klinik enthalten und belegt keinen Inklusivplatz. */
    expect(k.frei.map((p) => p.id)).toEqual(["klinik"]);
    expect(k.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(k.summe).toBe(0);
    /* Version 2026-11-24 (Bestände): wie bisher, die beiden teuersten frei. */
    expect(paketkosten(["industrie", "pflege", "klinik"], 2, liste, fg, false, undefined, "2026-11-24").frei.map((p) => p.id)).toEqual(["klinik", "pflege"]);
    const k1 = paketkosten(["industrie", "pflege"], 1, liste, fg, false, undefined, "2026-12-19");
    expect(k1.frei.map((p) => p.id)).toEqual(["pflege"]);
    expect(k1.nichtBerechnet.map((p) => p.id)).toEqual(["industrie"]);
    expect(paketkosten(["pflege", "klinik"], 0, liste, fg, false, undefined, "2026-12-19").summe).toBe(129);   // Klinik enthält Pflege (P-4)
    expect(paketkosten(["pflege", "klinik"], 0, liste, fg, false, undefined, "2026-11-24").summe).toBe(89 + 129);
  });

  it("heute (alle Module vorläufig aktiviert) ist kein Merkmal mehr „in Vorbereitung“; Preis und Buchung bleiben aus", () => {
    for (const p of paketeAngebot()) expect(p.inVorbereitung, p.id).toEqual([]);
  });

  it("Fixture (alle Module „geplant“): Pakete zeigen „In Vorbereitung“ je Merkmal", () => {
    const an = Object.fromEntries(paketeAngebot(GEPLANT).map((p) => [p.id, p]));
    expect(an.sicherheit.inVorbereitung).toEqual(expect.arrayContaining(["Wachbuch"]));
    expect(an.klinik.inVorbereitung.length).toBe(6);   // W54 (P-4): vier Klinik- und die zwei enthaltenen Pflegemodule
    expect(an.pflege.inVorbereitung.length).toBe(2);
    const ind = PAKETE_ROH.find((p) => p.id === "industrie");
    expect(inVorbereitungModule(ind, GEPLANT).map((x) => x.name).join(", ")).toMatch(/Anlagenbindung/);
    expect(inVorbereitungModule(ind, GEPLANT).length).toBe(PAKET_MERKMALE.industrie.length);
    expect(PAKETE.find((p) => p.id === "industrie").beschreibung).not.toMatch(/In Vorbereitung:/);   // echte Registry: nichts in Vorbereitung
  });
});

describe("Selbststart und automatische Buchung: nur Zustand 5", () => {
  const betrieb = (branche) => baueLeerenBetrieb({ name: "Test GmbH", branche, email: "a@b.de", land: "HE", raum: "r1" })
    .mandanten[0].einstellungen;

  it("heute bucht kein Selbststart irgendein Paket zu — für jede Branche", () => {
    for (const b of BRANCHEN) expect(betrieb(b.id).pakete, b.id).toEqual([]);
    for (const b of ["industrie", "produktion", "logistik", "sicherheit", "pflege", "klinik", "rettung"])
      expect(betrieb(b).pakete, b).toEqual([]);
  });

  it("paketFuerNeubuchung: Selbststart bucht nie still zu (auch bei Zustand 5 nicht); nur eine bewusst umgelegte Konstante bucht, und dann nur bei Zustand 5", () => {
    for (const id of PAKET_IDS) for (const z of [1, 2, 3, 4, 5]) {
      const [liste, freigaben] = ZUSTAND(id)[z];
      expect(paketFuerNeubuchung(id, liste, freigaben), `${id} ${z}`).toBeNull();
      expect(paketFuerNeubuchung(id, liste, freigaben, true), `${id} ${z} bewusst`).toBe(z === 5 ? id : null);
    }
    expect(paketFuerNeubuchung(null)).toBeNull();
  });
});

describe("Pilot: kostenlos, eingeschränkter Umfang, keine Rechnungspositionen", () => {
  const pilotBetrieb = { preisgestaltung: { pilot: { seit: "2026-11-03", von: "Betreiber", grund: "Pilotkunde" } } };

  it("pilotAktiv verlangt Datum und Betreiber; Freitext oder Wahrheitswert genügt nicht", () => {
    expect(pilotAktiv(pilotBetrieb)).toBe(true);
    for (const x of [{}, { preisgestaltung: {} }, { preisgestaltung: { pilot: true } },
      { preisgestaltung: { pilot: { seit: "gestern", von: "x", grund: "g" } } }, { preisgestaltung: { pilot: { seit: "2026-11-03" } } },
      { preisgestaltung: { pilot: { seit: "2026-11-03", von: "Betreiber" } } }, { preisgestaltung: { pilot: { seit: "2026-11-03", von: "Betreiber", grund: " " } } }, null])
      expect(pilotAktiv(x)).toBe(false);
  });

  it("im Pilot wird kein Paket berechnet, auch nicht in Zustand 5; alle bleiben gebucht", () => {
    for (const id of PAKET_IDS) for (const z of [1, 2, 3, 4, 5]) {
      const [liste, freigaben] = ZUSTAND(id)[z];
      const k = paketkosten([id], 0, liste, freigaben, true);
      expect(k.summe, `${id} ${z}`).toBe(0);
      expect(k.zahlend).toEqual([]);
      expect(k.nichtBerechnet.map((p) => p.id)).toEqual([id]);
      expect(k.gewaehlt.map((p) => p.id)).toEqual([id]);
      expect(preisFuer(stufeVon("basis"), 1, [10], [id], liste, freigaben, true).summePakete).toBe(0);
    }
  });

  it("die Pilotanzeige nennt nutzbare und nicht nutzbare Funktionen und suggeriert keinen vollen Umfang", () => {
    // heute (alle Module vorläufig aktiviert): alles nutzbar, nichts in Vorbereitung, weiterhin nicht berechnet
    /* W3 (2026-12-03): Namen statt Merkmal-Kennungen (merkmalName; pruefungen/pilot-anzeige.test.js). */
    /* E-6 E6-2: ohne Offenes kein „eingeschränkter Umfang“; ab Zustand 3 Preis „nicht festgelegt“ statt „In Vorbereitung“. */
    expect(paketAnzeige("klinik", { pilot: true })).toMatch(/^Pilot – freigeschaltet, nicht berechnet: nutzbar: .*Bereitschaftsdienst.*; in Vorbereitung: nichts\.$/);
    expect(paketAnzeige("industrie", { pilot: true })).toMatch(/nutzbar: Anlagenbindung.*; in Vorbereitung: nichts/);
    expect(paketAnzeige("sicherheit")).toBe("");
    expect(paketAnzeige("sicherheit", { freigaben: {} })).toBe("Zustand 3: technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen. Preis nicht festgelegt. Berechnung ausgesetzt, bis das Paket freigegeben ist.");
    expect(paketAnzeige("industrie")).toBe("");
    expect(paketAnzeige("industrie", { freigaben: {} })).toBe("Zustand 3: technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen. Preis nicht festgelegt. Berechnung ausgesetzt, bis das Paket freigegeben ist.");
    expect(paketAnzeige("kern")).toBe("");
    // Fixture (alle Module „geplant“): eingeschränkter Umfang
    const t = paketAnzeige("klinik", { pilot: true, liste: GEPLANT });
    expect(t).toMatch(/^Pilot – freigeschaltet, nicht berechnet \(eingeschränkter Umfang\): nutzbar: .*Fachkraftquote.*; in Vorbereitung: .*Bereitschaftsdienst/);
    expect(paketAnzeige("industrie", { pilot: true, liste: GEPLANT })).toMatch(/nutzbar: nichts; in Vorbereitung: .*Anlagenbindung/);
    expect(paketAnzeige("industrie", { liste: GEPLANT })).toBe("In Vorbereitung (Zustand 1: geplant). Berechnung ausgesetzt, bis das Paket freigegeben ist.");
  });

  it("nur der Betreiber setzt den Pilot: Leitung, Planung, Kundenrolle, Schichtverantwortung, Beschäftigte wirkungslos", () => {
    const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], email: `${id}@x.de` });
    const g = () => ({ version: 9, stand: 1, session: null, betreiber: {}, tarife: [], rechnungen: [], protokoll: [],
      pakete: [], adressaenderungen: [], selbststarts: [],
      mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [person("l1", "leitung", "ALLE"), person("p1", "planer", "ALLE"), person("s1", "subplaner", "e1"),
          person("a1", "mitarbeiter", "e1")],
        abweichungen: {}, anfragen: [], nachrichten: [], notrufe: [], status: "aktiv", tarif: "pro",
        preisgestaltung: {}, pakete: ["industrie"], selbstAngelegt: false }] });
    const PILOT = { seit: "2026-11-03", von: "Betreiber", grund: "Pilotkunde" };
    for (const [name, sitz] of [["Leitung", { rolle: "leitung", person: "l1", betrieb: 0 }],
      ["Planung", { rolle: "planer", person: "p1", betrieb: 0 }], ["Kundenrolle", { rolle: "kunde", person: "l1", betrieb: 0 }],
      ["Schichtverantwortung", { rolle: "subplaner", person: "s1", betrieb: 0 }],
      ["Beschäftigte", { rolle: "mitarbeiter", person: "a1", betrieb: 0 }]]) {
      const bestand = g();
      const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(bestand, sitz)));
      gelesen.mandanten[0].preisgestaltung = { pilot: PILOT };
      gelesen.mandanten[0].pakete = ["industrie", "pflege"];
      gelesen.pakete = [{ id: "pflege", zustand: 5, freigabe: "buchbar" }];
      const e = zusammenfuehren(bestand, gelesen, sitz);
      expect(pilotAktiv(e.mandanten[0]), name).toBe(false);
      expect(e.mandanten[0].pakete, name).toEqual(["industrie"]);
      expect(e.pakete, name).toEqual([]);
    }
    const bestand = g();
    const u = JSON.parse(JSON.stringify(bestand));
    u.mandanten[0].preisgestaltung = { pilot: PILOT };
    const e = zusammenfuehren(bestand, u, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(pilotAktiv(e.mandanten[0])).toBe(true);
  });
});

describe("Negativtests: der Client kann Zustand, Preis und Freigabe nicht setzen", () => {
  it("ein Betrieb mit mitgeschickten Zustands- und Preisfeldern ändert nichts an der Berechnung", () => {
    const m = { pakete: ["klinik"], zustand: 5, freigabe: "buchbar", aufpreis: 129,
      paketzustaende: { klinik: 5 }, preisgestaltung: { zustand: 5 } };
    const k = paketkosten(m.pakete, 0, BRANCHENMODULE, {});
    expect(k.summe).toBe(0);
    expect(k.nichtBerechnet.map((p) => p.id)).toEqual(["klinik"]);
    expect(paketZustand("klinik", BRANCHENMODULE, {})).toBe(3);
    expect(paketZustand("klinik")).toBe(5);
    expect(paketZustand("klinik", GEPLANT)).toBe(1);
    /* Isolierte Gegenprobe mit {} auch für industrie: */
    const ki = paketkosten(["industrie"], 0, BRANCHENMODULE, {});
    expect(ki.summe).toBe(0);
    expect(ki.nichtBerechnet.map((p) => p.id)).toEqual(["industrie"]);
    expect(paketZustand("industrie", BRANCHENMODULE, {})).toBe(3);
  });

  it("eine in der Registry als „freigegeben“ behauptete Zeile ohne Abnahme hebt den Zustand nicht über 2", () => {
    const liste = GEPLANT.map((m) => (m.pakete.includes("industrie") ? { ...m, status: "freigegeben" } : m));
    expect(paketZustand("industrie", liste, { industrie: FG("buchbar") })).toBe(2);
  });

  it("Betreiberfreigaben liegen nicht in Betriebsdaten und nicht in der Übermittlung (nur im Code)", () => {
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["industrie", "klinik", "pflege", "sicherheit"]);
    for (const f of Object.values(PAKET_FREIGABEN)) expect(Object.isFrozen(f)).toBe(true);
    const server = quelle("../server/lib/paketstand.mjs");
    expect(server).toMatch(/export const PAKET_FREIGABEN = Object\.freeze\(\{/);
  });
});

describe("G10: Bestand bleibt erhalten", () => {
  it("ein gebuchtes Paket bleibt in der Auswahl und wird nicht gelöscht, bei {} nicht berechnet", () => {
    const k = paketkosten(["sicherheit", "klinik"], 0, BRANCHENMODULE, {});
    expect(k.gewaehlt.map((p) => p.id).sort()).toEqual(["klinik", "sicherheit"]);
    expect(k.nichtBerechnet.map((p) => p.id).sort()).toEqual(["klinik", "sicherheit"]);
    expect(k.summe).toBe(0);
    const kLeer = paketkosten(["industrie", "pflege"], 0, BRANCHENMODULE, {});
    expect(kLeer.gewaehlt.map((p) => p.id).sort()).toEqual(["industrie", "pflege"]);
    expect(kLeer.nichtBerechnet.map((p) => p.id).sort()).toEqual(["industrie", "pflege"]);
    expect(kLeer.summe).toBe(0);
  });

  it("Merkmalsprüfung `kann` ist die der Paketlogik (Verhalten: pruefungen/g9-nachtrag.test.js)", () => {
    expect(appQuelle()).toMatch(/const kann = kannMerkmal;/);
    expect(quelle("../src/pruefung.jsx")).toMatch(/const kann = kannMerkmal;/);
  });

  it("Preisliste preisgestaltung.js kennt weder Paketstand noch Pilot", () => {
    expect(quelle("../src/preisgestaltung.js")).not.toMatch(/paketstand|pilot|paketBuchbar/);
  });
});

describe("Pfadliste: jede Stelle prüft den Zustand (Quelltext)", () => {
  const app = appQuelle();
  const main = quelle("../src/main.jsx");
  const pruef = quelle("../src/pruefung.jsx");
  const leer = quelle("../server/lib/leerbetrieb.mjs");

  it("Website-Rechner: Auswahl aus paketeAngebot, Berechnung nur über buchbare Auswahl", () => {
    expect(main).toMatch(/paketeAngebot\(\)\.map/);
    expect(main).toMatch(/preisFuer\(s, planer, standorte, buchbareAuswahl\(pakete\)\)/);
    expect(main).toMatch(/disabled=\{!p\.buchbar\}/);
    expect(main).toMatch(/\{p\.preisText\} – nicht buchbar/);   // E-6 E6-2: „Preis nicht festgelegt“ unter Zustand 5
  });

  it("Selbststart-Texte bewerben kein Geplantes als verfügbar", () => {
    const zeilen = main.split("\n").filter((z) => /^\s*\["(sicherheit|pflege|klinik|industrie|sonstige)", "/.test(z));
    expect(zeilen.length).toBe(5);
    /* W29: Die Zustandskennung folgt dynamisch dem echten Paketzustand (paketBuchbar):
       Zustand 5 (pflege, industrie) → als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht);
       Zustand 3 (sicherheit, klinik) → im Pilot nach Freischaltung durch den Betreiber. */
    expect(main).toMatch(/const paketHinweis = \(id\) => \(paketBuchbar\(id\)\s*\?\s*"– als Branchenpaket zubuchbar \(im Selbststart nicht automatisch gebucht\)"\s*:\s*"im Pilot nach Freischaltung durch den Betreiber"\);/);
    expect(main).toMatch(/\.map\(\(\[id, titel, text\]\) => \[id, titel, id === "sonstige" \? text : `\$\{text\} \$\{paketHinweis\(id\)\}`\]\);/);
    const [sich, pfl, kli, ind] = zeilen;
    for (const [z, p, buchbar] of [[sich, "sicherheit", true], [pfl, "pflege", true], [kli, "klinik", true], [ind, "industrie", true]]) {
      expect(merkmaleInVorbereitung(p), p).toEqual([]);
      expect(paketBuchbar(p), p).toBe(buchbar);
      expect(z, p).not.toMatch(/in Vorbereitung/);
    }
    expect(sich).toMatch(/Wachbuch/);
    expect(kli).toMatch(/Bereitschaft und Rufbereitschaft, geteilte Dienste/);
  });

  it("Selbststart (leerbetrieb) bucht nur über paketFuerNeubuchung", () => {
    expect(leer).toMatch(/paketFuerNeubuchung\(paketFuer\(br\)\)/);
    expect(leer).not.toMatch(/pakete: paketFuer\(br\) \?/);
  });

  it("Betreiberkonsole: Zustand statt Nutzbarkeit, kein Schalter zum Zubuchen, keine Summe, Pilot nur dort", () => {
    expect(app).toMatch(/const zustand = p\.pflicht \? 5 : paketZustand\(p\.id\);/);
    expect(app).toMatch(/const empfohlen = nutzbar && paketeFuerBranche/);
    expect(app).toMatch(/\{!p\.pflicht && \(nutzbar \|\| an \|\| pilot\) && \(/);
    expect(app).toMatch(/mandantPaketkosten\(m, tarifInklusive\)/);
    expect(app).toMatch(/eur0\(kosten\.summe\)/);
    expect(app).toMatch(/paketSchalten\(m, paket, an\)/);
    expect(app).toMatch(/setzePilot: \(mid, an\)/);
    /* W3 (2026-12-03): Merkmale mit Namen (merkmalName), Kennzeichnung „in Vorbereitung“ unverändert. */
    expect(app).toMatch(/merkmalNutzbar\(x\) \? merkmalName\(x\) : `\$\{merkmalName\(x\)\} \(in Vorbereitung\)`/);
  });

  it("Rechnung: keine Position für nicht berechnete Pakete; Vertragsübersicht: 0 € mit Zustandsanzeige", () => {
    /* Nachtrag 2 (M5): der Pilot für die Anzeige ist der des berechneten Monats, nicht der heutige Stand. */
    expect(app).toMatch(/const paketkosten_ = mandantPaketkosten\(m, gewaehlt\.paketeFrei \|\| 0, undefined, undefined, ym \? [\s\S]*?const pilot = paketkosten_\.pilot;/);
    expect(app).toMatch(/positionen\.push\(\.\.\.paketPositionen\(p, eur\)\);/);
    expect(app).toMatch(/paketAnzeige\(pk\.id, \{ pilot: p\.pilot,/);
    expect(app).toMatch(/const nichtBerechnet = \(p\.paketeNichtBerechnet \|\| \[\]\)\.some\(\(x\) => x\.id === pk\.id\);/);
    expect(app).toMatch(/nichtBerechnet \|\| frei \|\| enthalten \? eur\(0\) : eur\(pk\.angerechnet \? pk\.restbetrag : pk\.aufpreis\)/);
  });

  it("Prüfanzeige (pruefung.jsx): eine Paketliste, Summe nur Zustand 5", () => {
    expect(pruef).not.toMatch(/^const PAKETE = \[/m);
    expect(pruef).toMatch(/import \{ kannMerkmal, mandantPaketkosten, paketPositionen \} from "\.\/paketlogik\.js"/);
    expect(pruef).toMatch(/mandantPaketkosten\(m, \(t && t\.paketeFrei\) \|\| 0\)/);
    expect(pruef).toMatch(/paketPositionen\(p, eur\)/);
  });
});
