/* ==========================================================================
   Wachbuch-Nachtragsfrist (Betreiberentscheidung 2026-12-03, docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md §2) — fest, ohne Schalter.

     F1  Nachträge bis einschließlich 7 Kalendertage nach dem Ursprung (Tag 0 und 7 ja, Tag 8 und 30 nein) für alle, die nach den
         bestehenden Regeln eintragen; danach nur die Leitung, mit Pflichtbegründung (20–500 Zeichen). Begründung sonst nie.
     F2  Je Rolle: Beschäftigte, Planung, Leitung tragen ein (Posten am Tag); Schichtverantwortung, Betriebsrat, Kundenrolle über
         POST nie. Unberechtigt (fremder Ursprung) antwortet wie unbekannt — auch nach Ablauf der Frist.
     F3  Nachvollziehbarkeit: Erfassungszeit und Verfasser vom Server (keine Rückdatierung), Ursprung byte-gleich, kein Nachtrag zu
         einem Nachtrag, die Einheit erbt der Nachtrag vom Ursprung.
     F4  Gewöhnliche Einträge: heute oder gestern — auch im PUT-Weg (W13 Low), dort mit derselben Nachtragsregel; die Altrolle
         Kundenrolle (PUT) nur innerhalb der Frist. Ohne Betriebstag fail-closed.
     F5  Oberfläche: tagModus, Frist in der Maske, kein Bezug vorgewählt, Begründungsfeld nur für die Leitung nach Ablauf.
     F6  Keine Schalter mehr: CENTRIC_WACHBUCH_NACHTRAG_ALT/_TAGE sind entfernt (Server, Doku, Release-Liste).
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../server/lib/branchenmodule.mjs", async (original) => {
  const echt = await original();
  return { ...echt, BRANCHENMODULE: Object.freeze(echt.BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? Object.freeze({ ...x, status: "vorlaeufig" }) : x))) };
});

const { wachbuchAnhaengen, WB, WACHBUCH_RUECKTAGE, WACHBUCH_NACHTRAG_FRIST_TAGE, WACHBUCH_BEGRUENDUNG } = await import("../server/lib/modul-wachbuchweg.mjs");
const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
const { wachbuchZusammen, wachbuchTagGrund } = await import("../server/lib/modul-wachbuch.mjs");
const { darfEintragen } = await import("../server/lib/modul-wege.mjs");
const { tagModus, WachbuchEintrag, WACHBUCH_FRIST_HINWEIS, wachbuchAngabe } = await import("../src/module/wachbuch-eintrag.js");
const { modulKontext } = await import("../src/module/zugriff.js");

const HEUTE = "2026-12-03";
const tag = (n) => new Date(Date.parse(`${HEUTE}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const TAGE = [0, 7, 8, 30];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv" });
const MITBEST = { grundlage: "Betriebsvereinbarung 1/2026 (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const URS = (n, von = "a1") => ({ id: `wb-urs${von}x${String(n).padStart(2, "0")}`, datum: tag(n), uhrzeit: "07:00", objektId: "o1",
  art: "kontrollgang", text: "Rundgang (synthetisch)", vonId: von, erfasst: `${tag(n)}T07:05:00.000Z`, einheitId: "e2" });
const betrieb = () => {
  const ursprung = [...TAGE, 3].flatMap((n) => [URS(n), URS(n, "a2")]);
  return {
    id: "m1", name: "Wache Nord", pakete: ["sicherheit"], einheiten: [{ id: "e1", name: "Team 1" }, { id: "e2", name: "Team 2" }],
    personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
    objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Tor", einheitId: "e1" }] }],
    postenPlan: Object.fromEntries(["l1", "p1", "a1", "a2"].flatMap((p) => [0, 1, 3, 7, 8, 30].map((n) => [`${p}|${tag(n)}`, "po1"]))),
    wachbuch: Object.fromEntries(ursprung.map((e) => [`${e.id}|${e.datum}`, e])),
    einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { ...MITBEST } } } },
    abweichungen: {}, abwesenheiten: [], anfragen: [], nachrichten: [],
  };
};
const BEGR = "Bericht des Kunden kam erst nach der Frist (synthetisch).";
const nachtrag = (n, extra = {}) => ({ datum: tag(n), uhrzeit: "09:00", objektId: "o1", art: "kontrollgang", text: "Ergänzung (synthetisch)",
  nachtragZu: URS(n).id, ...extra });
const AK = { MA: { personId: "a1", rolle: "mitarbeiter" }, PL: { personId: "p1", rolle: "planer" }, LT: { personId: "l1", rolle: "leitung" },
  SV: { personId: "p1", rolle: "subplaner" }, BR: { personId: "p1", rolle: "betriebsrat" }, KD: { personId: "l1", rolle: "kunde" } };
const JETZT = `${HEUTE}T10:00:00.000Z`;
const O = { jetzt: JETZT, id: "wb-servererzeugt1", heute: HEUTE, liste: BRANCHENMODULE };
const ohnePosten = (wer) => { const m = betrieb(); m.postenPlan = Object.fromEntries(Object.entries(m.postenPlan).filter(([k]) => !k.startsWith(`${wer}|`))); return m; };
const ohneKennung = (r) => ({ ...r, grund: String(r.grund || "").replace(/wb-[A-Za-z0-9_-]+/g, "X") });

describe("F1/F2 — POST /api/wachbuch: Rolle × Frist", () => {
  it("Konstanten", () => {
    expect(WACHBUCH_RUECKTAGE).toBe(1);
    expect(WACHBUCH_NACHTRAG_FRIST_TAGE).toBe(7);
    expect(WACHBUCH_BEGRUENDUNG).toEqual({ min: 20, max: 500 });
  });

  for (const r of ["MA", "PL"]) {
    it(`${r}: Tag 0 und 7 ja, Tag 8 und 30 nein — auch mit Begründung`, () => {
      for (const n of [0, 7]) {
        const e = wachbuchAnhaengen(betrieb(), AK[r], nachtrag(n), O);
        expect(e.status, `${n}: ${e.grund}`).toBeUndefined();
      }
      for (const n of [8, 30]) {
        expect(wachbuchAnhaengen(betrieb(), AK[r], nachtrag(n), O), String(n)).toMatchObject({ status: 422, code: WB.TAG });
        const mit = wachbuchAnhaengen(betrieb(), AK[r], nachtrag(n, { begruendung: BEGR }), O);
        expect(mit, String(n)).toMatchObject({ status: 422, code: WB.TAG });
        expect(mit.grund).toMatch(/nur durch die Leitung/);
      }
    });
  }

  it("LT: Tag 0 und 7 ohne Begründung; Tag 8 und 30 nur mit Begründung (gespeichert); Begründung zu kurz oder innerhalb der Frist → 422", () => {
    for (const n of [0, 7]) {
      expect(wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n), O).status).toBeUndefined();
      expect(wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n, { begruendung: BEGR }), O)).toMatchObject({ status: 422, code: WB.TAG });
    }
    for (const n of [8, 30]) {
      expect(wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n), O)).toMatchObject({ status: 422, code: WB.TAG });
      expect(wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n, { begruendung: "  zu kurz  " }), O)).toMatchObject({ status: 422, code: WB.TAG });
      expect(wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n, { begruendung: "x".repeat(501) }), O)).toMatchObject({ status: 422 });
      const ok = wachbuchAnhaengen(betrieb(), AK.LT, nachtrag(n, { begruendung: `  ${BEGR}  ` }), O);
      expect(ok.status, ok.grund).toBeUndefined();
      expect(ok.eintrag).toMatchObject({ nachtragZu: URS(n).id, begruendung: BEGR, vonId: "l1", erfasst: JETZT, datum: tag(n) });
    }
  });

  it("Posten-Bindung (Koordinator/W13 2026-12-03): Nachträge der Leitung ohne Posten — Tag 3 ohne, Tag 8 mit Begründung; Rahmen ist ihre Sicht", () => {
    const m0 = ohnePosten("l1");
    const t3 = wachbuchAnhaengen(m0, AK.LT, nachtrag(3), O);
    expect(t3.status, t3.grund).toBeUndefined();
    expect(t3.eintrag).toMatchObject({ vonId: "l1", einheitId: "e2", objektId: "o1", nachtragZu: URS(3).id });
    for (const n of [7, 8, 30]) {
      const ok = wachbuchAnhaengen(ohnePosten("l1"), AK.LT, nachtrag(n, n > 7 ? { begruendung: BEGR } : {}), O);
      expect(ok.status, `${n}: ${ok.grund}`).toBeUndefined();
      expect(ok.eintrag).toMatchObject({ vonId: "l1", einheitId: "e2", objektId: "o1" });
    }
    expect(wachbuchAnhaengen(ohnePosten("l1"), AK.LT, nachtrag(8), O)).toMatchObject({ status: 422, code: WB.TAG });
    /* Ein unsichtbarer oder unbekannter Bezug bleibt unbekannt (Formfehler), nicht Posten. */
    expect(wachbuchAnhaengen(ohnePosten("l1"), AK.LT, nachtrag(3, { nachtragZu: "wb-gibtsnicht01" }), O)).toMatchObject({ status: 422, code: WB.FORM });
  });

  it("Posten-Bindung bleibt: gewöhnlicher Eintrag der Leitung, Planung, Beschäftigte, Demo-Leitung, Leitung ohne Person", () => {
    const neuE = (n) => ({ datum: tag(n), uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Neu (synthetisch)" });
    for (const n of [0, 1]) expect(wachbuchAnhaengen(ohnePosten("l1"), AK.LT, neuE(n), O), String(n)).toMatchObject({ status: 403, code: WB.POSTEN });
    for (const [r, p] of [["MA", "a1"], ["PL", "p1"]]) for (const n of [0, 3, 7])
      expect(wachbuchAnhaengen(ohnePosten(p), AK[r], nachtrag(n), O), `${r} ${n}`).toMatchObject({ status: 403, code: WB.POSTEN });
    expect(wachbuchAnhaengen(ohnePosten("l1"), { ...AK.LT, demo: true }, nachtrag(3), O)).toMatchObject({ status: 403, code: WB.ROLLE });
    expect(wachbuchAnhaengen(ohnePosten("l1"), { personId: "", rolle: "leitung" }, nachtrag(3), O)).toMatchObject({ status: 403, code: WB.PERSON });
    expect(wachbuchAnhaengen(ohnePosten("l1"), { personId: "lx", rolle: "leitung" }, nachtrag(3), O)).toMatchObject({ status: 403, code: WB.PERSON });
  });

  it("Posten-Bindung im PUT-Weg: dasselbe Prädikat (Leitung, nicht Demo, aktive Person); Kundenrolle, Planung, gewöhnliche Einträge gebunden; Begründung getrimmt", () => {
    const alt = ohnePosten("l1");
    const kt = (rolle, extra = {}) => ({ person: "l1", rolle, jetzt: JETZT, darfEintragen: darfEintragen(alt), geloescht: [], einheiten: alt.einheiten,
      heute: HEUTE, demo: false, personAktiv: true, ...extra });
    const mitE = (e) => ({ ...alt, wachbuch: { ...alt.wachbuch, [`wb-neu0000001|${e.datum}`]: { id: "wb-neu0000001", ...e } } });
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("leitung")).grund).toBeUndefined();
    const r8 = wachbuchZusammen(alt, mitE(nachtrag(8, { begruendung: `  ${BEGR}  ` })), kt("leitung"));
    expect(r8.grund).toBeUndefined();
    expect(r8.mandant.wachbuch[`wb-neu0000001|${tag(8)}`]).toMatchObject({ begruendung: BEGR, vonId: "l1", einheitId: "e2" });
    const neuE = { datum: tag(0), uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Neu (synthetisch)" };
    expect(wachbuchZusammen(alt, mitE(neuE), kt("leitung")).grund).toMatch(/im Dienst/);
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("kunde")).grund).toMatch(/im Dienst/);
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("planer")).grund).toMatch(/im Dienst/);
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("leitung", { demo: true })).grund).toMatch(/im Dienst/);
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("leitung", { personAktiv: false })).grund).toMatch(/im Dienst/);
    expect(wachbuchZusammen(alt, mitE(nachtrag(3)), kt("leitung", { personAktiv: undefined })).grund).toMatch(/im Dienst/);
    const wege = readFileSync("server/lib/modul-wege.mjs", "utf8");
    expect(wege).toMatch(/demo: !!\(ktx\.sitzung && ktx\.sitzung\.demo\), personAktiv: !!aktivePerson\(altM, person, heute\)/);
  });

  it("SV, BR, Kundenrolle: über POST nie (403), an jedem Tag", () => {
    for (const r of ["SV", "BR", "KD"]) for (const n of TAGE)
      expect(wachbuchAnhaengen(betrieb(), AK[r], nachtrag(n), O), `${r} ${n}`).toMatchObject({ status: 403, code: WB.ROLLE });
  });

  it("unberechtigt: ein fremder (unsichtbarer) Ursprung antwortet wie ein unbekannter — innerhalb und nach der Frist", () => {
    for (const n of TAGE) {
      const fremd = wachbuchAnhaengen(betrieb(), AK.MA, nachtrag(n, { nachtragZu: URS(n, "a2").id }), O);
      const unbekannt = wachbuchAnhaengen(betrieb(), AK.MA, nachtrag(n, { nachtragZu: "wb-gibtsnicht01" }), O);
      expect(fremd.status, String(n)).toBeGreaterThanOrEqual(400);
      expect(ohneKennung(fremd), String(n)).toEqual(ohneKennung(unbekannt));
    }
  });

  it("gewöhnliche Einträge: heute und gestern; älter nie (auch nicht für die Leitung, auch nicht mit Begründung); Zukunft nie", () => {
    const neu = (n, extra = {}) => ({ datum: tag(n), uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Neu (synthetisch)", ...extra });
    for (const r of ["MA", "PL", "LT"]) {
      expect(wachbuchAnhaengen(betrieb(), AK[r], neu(0), O).status, r).toBeUndefined();
      expect(wachbuchAnhaengen(betrieb(), AK[r], neu(1), O).status, r).toBeUndefined();
      for (const n of [3, 7, 8, 30]) expect(wachbuchAnhaengen(betrieb(), AK[r], neu(n), O), `${r} ${n}`).toMatchObject({ status: 422, code: WB.TAG });
      expect(wachbuchAnhaengen(betrieb(), AK[r], neu(0, { begruendung: BEGR }), O), r).toMatchObject({ status: 422, code: WB.TAG });
      expect(wachbuchAnhaengen(betrieb(), AK[r], { ...neu(0), datum: "2026-12-04" }, O), r).toMatchObject({ status: 422, code: WB.TAG });
    }
  });
});

describe("F3 — Nachvollziehbarkeit", () => {
  it("Server setzt Zeit und Verfasser (keine Rückdatierung), Ursprung byte-gleich, Einheit vom Ursprung geerbt, kein Nachtrag zum Nachtrag", () => {
    const m = betrieb();
    const vorher = JSON.stringify(m.wachbuch);
    const r = wachbuchAnhaengen(m, AK.MA, nachtrag(7), O);
    expect(r.eintrag.erfasst).toBe(JETZT);
    expect(r.eintrag.erfasst.slice(0, 10)).not.toBe(r.eintrag.datum);
    expect(r.eintrag.vonId).toBe("a1");
    expect(r.eintrag.einheitId).toBe("e2");                        // Ursprung e2, Posten am Tag e1: geerbt vom Ursprung
    expect(JSON.stringify(m.wachbuch)).toBe(vorher);
    for (const k of Object.keys(m.wachbuch)) expect(r.mandant.wachbuch[k]).toEqual(m.wachbuch[k]);
    expect(wachbuchAnhaengen(r.mandant, AK.LT, nachtrag(7, { nachtragZu: r.eintrag.id }), { ...O, id: "wb-servererzeugt2" }))
      .toMatchObject({ status: 422, code: WB.FORM });
    /* Erfassungszeit oder Verfasser aus dem Rumpf: abgewiesen. */
    expect(wachbuchAnhaengen(betrieb(), AK.MA, nachtrag(7, { erfasst: `${tag(7)}T08:00:00.000Z` }), O)).toMatchObject({ status: 400 });
  });
});

describe("F4 — PUT /api/bestand (wachbuchZusammen): dieselbe Regel", () => {
  const alt = betrieb();
  const ktx = (rolle, person, extra = {}) => ({ person, rolle, jetzt: JETZT, darfEintragen: darfEintragen(alt), geloescht: [],
    einheiten: alt.einheiten, heute: HEUTE, ...extra });
  const mit = (e) => ({ ...alt, wachbuch: { ...alt.wachbuch, [`wb-neu0000001|${e.datum}`]: { id: "wb-neu0000001", ...e } } });
  const neu = (n) => ({ datum: tag(n), uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Neu (synthetisch)" });

  it("Leitung, Planung, Kundenrolle × Tag 0, 7, 8, 30", () => {
    for (const [rolle, p] of [["leitung", "l1"], ["planer", "p1"], ["kunde", "l1"]]) {
      for (const n of [0, 7]) expect(wachbuchZusammen(alt, mit(nachtrag(n)), ktx(rolle, p)).grund, `${rolle} ${n}`).toBeUndefined();
      for (const n of [8, 30]) {
        expect(wachbuchZusammen(alt, mit(nachtrag(n)), ktx(rolle, p)).grund, `${rolle} ${n}`).toMatch(/Leitung|Begründung/);
        const g = wachbuchZusammen(alt, mit(nachtrag(n, { begruendung: BEGR })), ktx(rolle, p)).grund;
        if (rolle === "leitung") expect(g, `${rolle} ${n}`).toBeUndefined();
        else expect(g, `${rolle} ${n}`).toMatch(/nur durch die Leitung/);
      }
    }
  });

  it("gewöhnliche Einträge heute/gestern; älter und Zukunft nie; Gespeichertes unberührt; ohne Betriebstag fail-closed", () => {
    expect(wachbuchZusammen(alt, mit(neu(0)), ktx("leitung", "l1")).grund).toBeUndefined();
    expect(wachbuchZusammen(alt, mit(neu(1)), ktx("planer", "p1")).grund).toBeUndefined();
    for (const n of [3, 30]) expect(wachbuchZusammen(alt, mit(neu(n)), ktx("leitung", "l1")).grund).toMatch(/heute oder gestern/);
    expect(wachbuchZusammen(alt, mit({ ...neu(0), datum: "2026-12-04" }), ktx("leitung", "l1")).grund).toMatch(/heute oder gestern/);
    expect(wachbuchZusammen(alt, { ...alt }, ktx("leitung", "l1")).grund).toBeUndefined();
    expect(wachbuchZusammen(alt, mit(neu(0)), ktx("leitung", "l1", { heute: undefined })).grund).toMatch(/Betriebstag/);
    expect(readFileSync("server/lib/modul-wege.mjs", "utf8")).toMatch(/heute = betriebstag\(\);[\s\S]{0,300}heute, rolle: ktx\.sitzung && ktx\.sitzung\.rolle/);
  });

  it("die Regel hängt nicht an der Existenz des Bezugs (kein Orakel)", () => {
    for (const n of TAGE) expect(wachbuchTagGrund(nachtrag(n), { heute: HEUTE, rolle: "mitarbeiter" }))
      .toBe(wachbuchTagGrund(nachtrag(n, { nachtragZu: "wb-gibtsnicht01" }), { heute: HEUTE, rolle: "mitarbeiter" }));
  });
});

describe("F5 — Oberfläche", () => {
  it("tagModus", () => {
    expect(tagModus(HEUTE, HEUTE)).toBe("eintrag");
    expect(tagModus(tag(1), HEUTE)).toBe("eintrag");
    expect(tagModus(tag(3), HEUTE)).toBe("nachtrag");
    expect(tagModus(tag(7), HEUTE)).toBe("nachtrag");
    expect(tagModus(tag(8), HEUTE)).toBe(null);
    expect(tagModus(tag(8), HEUTE, { spaet: true })).toBe("nachtrag-spaet");
    expect(tagModus(tag(30), HEUTE, { spaet: true })).toBe("nachtrag-spaet");
    expect(tagModus("2026-12-04", HEUTE, { spaet: true })).toBe(null);
    expect(tagModus("kaputt", HEUTE, { spaet: true })).toBe(null);
  });

  it("modulKontext: nur die Leitung bekommt den Nachtrag nach Ablauf (nicht Planung, Beschäftigte, Kundenrolle, Demo)", () => {
    expect(modulKontext({ sitz: { rolle: "leitung" } }).wachbuchNachtragSpaet).toBe(true);
    for (const r of ["planer", "mitarbeiter", "kunde", "subplaner", "betriebsrat"])
      expect(modulKontext({ sitz: { rolle: r } }).wachbuchNachtragSpaet, r).toBe(false);
    expect(modulKontext({ sitz: { rolle: "leitung", demo: true } }).wachbuchNachtragSpaet).toBe(false);
  });

  const kk = (person, datum, extra = {}) => ({ m: betrieb(), datum, heute: HEUTE, person, wachbuchEintragen: true,
    wachbuchZugriff: person === "a1" ? "eigene" : "voll", akt: { wachbuchEintragen: async () => ({}) }, ...extra });
  const html = (x) => renderToStaticMarkup(h(WachbuchEintrag, { k: x }));

  it("Maske: Frist sichtbar; älterer Tag nur Nachtrag, kein Bezug vorgewählt, Eintragen gesperrt", () => {
    const t = html(kk("a1", tag(7)));
    expect(t).toContain(WACHBUCH_FRIST_HINWEIS);
    expect(WACHBUCH_FRIST_HINWEIS).toMatch(/7 Tage/);
    expect(t).toContain("Nachtrag zu einem Eintrag");
    expect(t).toMatch(/<option value="" selected="">— Eintrag wählen —<\/option>/);
    expect(t).not.toMatch(/— neuer Eintrag —/);
    expect(t).toMatch(/<button type="submit" disabled="">/);
    expect(t).not.toMatch(/Begründung \(Pflicht/);
    expect(html(kk("a1", HEUTE))).toContain(WACHBUCH_FRIST_HINWEIS);
  });

  it("Maske nach Ablauf: Beschäftigte nur der Hinweis; Leitung mit Pflichtfeld Begründung", () => {
    expect(html(kk("a1", tag(8)))).toBe(`<p>${WACHBUCH_FRIST_HINWEIS}</p>`);
    const lt = html(kk("l1", tag(8), { wachbuchNachtragSpaet: true }));
    expect(lt).toContain("Nachtrag nach Ablauf der Frist");
    expect(lt).toMatch(/Begründung \(Pflicht, 20 bis 500 Zeichen\)<textarea[^>]*required=""/);
    expect(lt).toMatch(/<option value="" selected="">— Eintrag wählen —<\/option>/);
  });

  it("Maske: die Leitung ohne Posten am Tag bekommt die Nachtragsmaske (Objekte mit Ursprung), innerhalb und nach der Frist; Beschäftigte nicht", () => {
    const m = betrieb();
    m.postenPlan = Object.fromEntries(Object.entries(m.postenPlan).filter(([key]) => !key.startsWith("l1|")));
    const lt = html(kk("l1", tag(8), { m, wachbuchNachtragSpaet: true }));
    expect(lt).toContain("Nachtrag nach Ablauf der Frist");
    expect(lt).toMatch(/<option value="o1"[^>]*>Objekt Nord<\/option>/);
    expect(html(kk("l1", tag(3), { m, wachbuchNachtragSpaet: true }))).toContain("Nachtrag zu einem Eintrag");
    expect(html(kk("a1", tag(3), { m: (() => { const x = betrieb(); x.postenPlan = {}; return x; })() }))).toMatch(/auf einem Posten/);
  });

  it("Maske heute/gestern: Leitung ohne Posten bekommt den Nachtragsmodus (Objekte mit Ursprung, kein neuer Eintrag); mit Posten wie bisher", () => {
    const m = betrieb();
    m.postenPlan = Object.fromEntries(Object.entries(m.postenPlan).filter(([key]) => !key.startsWith("l1|")));
    const t0 = html(kk("l1", HEUTE, { m, wachbuchNachtragSpaet: true }));
    expect(t0).toContain("Nachtrag zu einem Eintrag");
    expect(t0).toMatch(/<option value="" selected="">— Eintrag wählen —<\/option>/);
    expect(t0).not.toMatch(/— neuer Eintrag —/);
    expect(t0).toMatch(/<option value="o1"[^>]*>Objekt Nord<\/option>/);
    /* Gestern ohne Ursprung am Tag: nur der Posten-Hinweis. */
    expect(html(kk("l1", tag(1), { m, wachbuchNachtragSpaet: true }))).toMatch(/auf einem Posten/);
    /* Mit Posten: gewöhnlicher Eintrag wie bisher. */
    expect(html(kk("l1", HEUTE, { wachbuchNachtragSpaet: true }))).toContain("Neuer Eintrag");
    /* Planung ohne Posten: kein Nachtragsmodus. */
    const mp = betrieb(); mp.postenPlan = {};
    expect(html(kk("p1", HEUTE, { m: mp }))).toMatch(/auf einem Posten/);
  });

  it("wachbuchAngabe: Begründung nur mit Bezug und Wert", () => {
    const basis = { id: "wb-abcdef01", datum: tag(8), uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "t" };
    expect(wachbuchAngabe({ ...basis, nachtragZu: "wb-x00001", begruendung: ` ${BEGR} ` }).begruendung).toBe(BEGR);
    expect("begruendung" in wachbuchAngabe({ ...basis, begruendung: BEGR })).toBe(false);
    expect("begruendung" in wachbuchAngabe({ ...basis, nachtragZu: "wb-x00001", begruendung: "  " })).toBe(false);
  });
});

describe("F6 — keine Schalter mehr", () => {
  it("CENTRIC_WACHBUCH_NACHTRAG_ALT/_TAGE nirgends gelesen oder dokumentiert; GET meldet keine Frist", () => {
    for (const f of ["server/lib/schalter.mjs", "server/funktionen/daten.mjs", "server/lib/modul-wachbuchweg.mjs", "server/lib/modul-wege.mjs",
      ".env.example", "docs/BETRIEBSHANDBUCH.md", "docs/acc45/RELEASE-SCHALTER.json", "src/speicher.js", "src/module/zugriff.js"])
      expect(readFileSync(f, "utf8"), f).not.toMatch(/CENTRIC_WACHBUCH_NACHTRAG|wachbuchNachtragTage|wachbuchNachtragRuecktage/);
  });
});
