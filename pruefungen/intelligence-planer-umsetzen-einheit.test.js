/* ==========================================================================
   UMSETZUNGEN IM BESTEHENDEN PLAN — JE EINHEIT (Wohnbereich, Station)

   Ist ein Bedarf je Einheit hinterlegt, kommen „über“ und „unter“ Bedarf aus der Einheit der Person, nie aus der Summe des Betriebs
   (server/lib/engine/planer-umsetzen.mjs, Kopf „JE EINHEIT“).
   1. Betriebsweit ausgeglichen, je Einheit nicht: Überhang und Lücke zweier Wohnbereiche heben sich nicht mehr auf.
   2. Der Überhang eines Wohnbereichs führt nie zu einer Umsetzung in einem anderen, der selbst auf Bedarf besetzt ist.
   3. Fachkraftquote je Einheit und am betriebsweiten Dienst: keine Umsetzung, nach der mehr Fachkräfte fehlen; Fachkräfte zuerst, wo sie fehlen.
   4. Konto je Einheit und Summen; jede Zeile besteht die Nachprüfung des Planers; Personen ohne Einsatzbereich werden nicht umgesetzt.
   5. Ohne Bedarf je Einheit: Ergebnis wie bisher (keine neuen Felder).
   6. Anzeige und Oberfläche: Einheit in der Zeile, Hinweis, Konto je Einheit.
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-umsetzen-einheit.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { umsetzungenVorschlagen } from "../server/lib/engine/planer-umsetzen.mjs";
import { nachpruefen } from "../server/lib/engine/planer.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { fachkraftLage, fachkraftQuoteDienste } from "../server/lib/engine/befunde.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { UMSETZEN_TEXTE, umsetzungAnzeige } from "../src/lib/planer-umsetzen.js";
import { PlanerUmsetzungenAnsicht } from "../src/komponenten/planer-umsetzungen.jsx";

const YM = "2027-03", HEUTE = "2027-02-15";
const D = "2027-03-10";   // Mittwoch
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.getOwnPropertyNames(o)) deepFreeze(o[k]); } return o; };
const BEDARF = { F: 2, S: 1, N: 1 };

/**
 * Zwei Wohnbereiche (WB1: a0…a5, WB2: b0…b5) und ein Springerpool (s0), alle ohne Schichtfolge. Bedarf je Einheit Montag bis Donnerstag:
 * Früh 2, Spät 1, Nacht 1 (sonst 0); betriebsweit das Doppelte. `plan`: Einteilungen des Tags D ({ Person: Dienst }).
 * `mitBedarf: false`: kein Bedarf je Einheit (betriebsweiter Modus).
 */
function betrieb(plan, { mitBedarf = true, aendern = () => {} } = {}) {
  const m = baueLeerenBetrieb({ name: "Bereichsbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const vorlage = m.einheiten[0];
  const je = (v) => ({ mo_do: v, fr: 0, sa: 0, so: 0 });
  const bedarf = () => Object.fromEntries(Object.entries(BEDARF).map(([k, v]) => [k, je(v)]));
  m.einheiten = [{ ...vorlage, id: "WB1", name: "Wohnbereich 1", pool: false, ...(mitBedarf ? { bedarf: bedarf() } : {}) },
    { ...vorlage, id: "WB2", name: "Wohnbereich 2", pool: false, ...(mitBedarf ? { bedarf: bedarf() } : {}) },
    { ...vorlage, id: "SP", name: "Springerpool", pool: true }];
  for (const e of m.einheiten) if (!mitBedarf || e.pool) delete e.bedarf;
  const person = (id, einheit) => ({ id, vorname: "Test", nachname: `Person ${id}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: einheit, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [], springer: true });
  m.personen = [...Array.from({ length: 6 }, (_, i) => person(`a${i}`, "WB1")), ...Array.from({ length: 6 }, (_, i) => person(`b${i}`, "WB2")), person("s0", "SP")];
  for (const d of m.dienstarten) d.mindest = je(2 * BEDARF[d.id]);
  m.abwesenheiten = [];
  m.abweichungen = Object.fromEntries(Object.entries(plan).map(([pid, dienst]) => [`${pid}|${D}`, dienst]));
  aendern(m);
  return m;
}
const suche = (m, opt = {}) => umsetzungenVorschlagen(m, YM, { heute: HEUTE, ...opt });
const amTag = (r) => r.vorschlaege.filter((v) => v.datum === D);
const kurz = (r) => amTag(r).map((v) => `${v.einheitId}:${v.personId}:${v.vonDienstId}>${v.nachDienstId}`);
const mit = (m, v) => ({ ...m, abweichungen: { ...m.abweichungen, [`${v.personId}|${v.datum}`]: v.nachDienstId } });
const ohne = (m, v) => ({ ...m, abweichungen: { ...m.abweichungen, [`${v.personId}|${v.datum}`]: "-" } });
const einheitLuecken = (m, eid) => mitTagesdatum(HEUTE, () => Object.values(besetzungEinheit(m, eid, D)).reduce((s, b) => s + (b.soll === null ? 0 : Math.max(0, -b.diff)), 0));

/* WB1: Früh 1 von 2, Nacht 2 von 1. WB2: Früh 3 von 2, Nacht 0 von 1. Betriebsweit: Früh 4 von 4, Spät 2 von 2, Nacht 2 von 2. */
const AUSGEGLICHEN = { a0: "F", a1: "S", a2: "N", a3: "N", b0: "F", b1: "F", b2: "F", b3: "S" };
/* WB1 genau auf Bedarf. WB2: Früh 1 von 2, Nacht 2 von 1. Betriebsweit: Früh 3 von 4, Nacht 3 von 2. */
const FREMDER_UEBERHANG = { a0: "F", a1: "F", a2: "S", a3: "N", b0: "F", b1: "S", b2: "N", b3: "N" };

describe("1. Betriebsweit ausgeglichen, je Einheit nicht", () => {
  it("betriebsweit gerechnet (ohne Bedarf je Einheit) gibt es am Tag keine Umsetzung: Überhang und Lücke heben sich auf", () => {
    const m = betrieb(AUSGEGLICHEN, { mitBedarf: false });
    expect(mitTagesdatum(HEUTE, () => Object.values(besetzung(m, D)).map((b) => b.diff))).toEqual([0, 0, 0]);
    expect(amTag(suche(m))).toEqual([]);
  });
  it("je Einheit: in jedem Wohnbereich wechselt eine Person vom überbesetzten in den unterbesetzten Dienst; der Betrieb bleibt unverändert", () => {
    const m = deepFreeze(betrieb(AUSGEGLICHEN));
    const vorher = JSON.stringify(m);
    const r = suche(m);
    expect(r.status).toBe("ok");
    expect(kurz(r)).toEqual(["WB1:a2:N>F", "WB2:b0:F>N"]);
    expect(JSON.stringify(m)).toBe(vorher);
    /* Begründung und Wirkung sind die Werte der Einheit, nicht des Betriebs. */
    expect(amTag(r)[0]).toMatchObject({ einheitId: "WB1", von: { bedarf: 1, besetzt: 2 }, nach: { bedarf: 2, besetzt: 1, fehltVorher: 1, fehltNachher: 0 } });
    expect(amTag(r)[1]).toMatchObject({ einheitId: "WB2", von: { bedarf: 2, besetzt: 3 }, nach: { bedarf: 1, besetzt: 0, fehltVorher: 1, fehltNachher: 0 } });
    const nach = amTag(r).reduce(mit, m);
    expect([einheitLuecken(m, "WB1"), einheitLuecken(m, "WB2")]).toEqual([1, 1]);
    expect([einheitLuecken(nach, "WB1"), einheitLuecken(nach, "WB2")]).toEqual([0, 0]);
  });
});

describe("2. Der Überhang eines Wohnbereichs verfälscht keinen anderen", () => {
  it("betriebsweit gerechnet träfe die Umsetzung eine Person aus dem Wohnbereich, der auf Bedarf besetzt ist (Grund der Umstellung)", () => {
    const r = suche(betrieb(FREMDER_UEBERHANG, { mitBedarf: false }));
    expect(amTag(r).map((v) => v.personId)).toEqual(["a3"]);
  });
  it("je Einheit: umgesetzt wird nur im Wohnbereich mit Überhang und Lücke; der andere bleibt, wie er ist", () => {
    const m = betrieb(FREMDER_UEBERHANG);
    const r = suche(m);
    expect(kurz(r)).toEqual(["WB2:b2:N>F"]);
    const nach = amTag(r).reduce(mit, m);
    expect(mitTagesdatum(HEUTE, () => Object.values(besetzungEinheit(nach, "WB1", D)).map((b) => b.diff))).toEqual([0, 0, 0]);
    expect(mitTagesdatum(HEUTE, () => Object.values(besetzungEinheit(nach, "WB2", D)).map((b) => b.diff))).toEqual([0, 0, 0]);
  });
  it("ein Überhang ohne Lücke in derselben Einheit führt zu keiner Umsetzung (die Person wechselt den Dienst, nie den Bereich)", () => {
    /* WB1: Nacht 2 von 1, sonst auf Bedarf. WB2: Früh 1 von 2, sonst auf Bedarf. */
    const r = suche(betrieb({ a0: "F", a1: "F", a2: "S", a3: "N", a4: "N", b0: "F", b1: "S", b2: "N" }));
    expect(amTag(r)).toEqual([]);
    expect(r.einheiten.map((e) => [e.einheitId, e.fehltVorher, e.fehltNachher])).toEqual([["WB1", expect.any(Number), expect.any(Number)], ["WB2", expect.any(Number), expect.any(Number)]]);
    for (const e of r.einheiten) expect(e.fehltNachher).toBe(e.fehltVorher);
  });
});

describe("3. Fachkraftquote je Einheit und am betriebsweiten Dienst", () => {
  /* Quote 50 % an Früh und Nacht; Fachkräfte (q1): a2 und b2. */
  const mitQuote = (plan, fk) => betrieb(plan, { aendern: (m) => {
    m.pakete = ["pflege"];
    for (const d of m.dienstarten) if (d.id !== "S") d.fachkraftQuote = 0.5;
    for (const p of m.personen) if (fk.includes(p.id)) p.qualifikationen = ["q1"];
  } });
  it("die Quote wirkt im Fixture (Modul gebucht, Qualifikation gekennzeichnet)", () => {
    expect(fachkraftQuoteDienste(mitQuote(FREMDER_UEBERHANG, ["b2"])).size).toBe(2);
  });
  it("die einzige Fachkraft der Nacht bleibt: sonst fehlte dort in der Einheit eine Fachkraft zur Quote — die andere Person wechselt", () => {
    /* WB2: Früh b0 (Fachkraft, 1 von 2), Nacht b2 (Fachkraft) und b3: Nach dem Wechsel von b2 wäre die Nacht mit b3 allein unter der Quote. */
    const m = mitQuote(FREMDER_UEBERHANG, ["a0", "a3", "b0", "b2"]);
    const r = suche(m);
    expect(kurz(r)).toEqual(["WB2:b3:N>F"]);
    const nach = amTag(r).reduce(mit, m);
    expect(mitTagesdatum(HEUTE, () => ["F", "N"].map((k) => fachkraftLage(nach, D, k).erfuellt))).toEqual([true, true]);
  });
  it("fehlt im aufnehmenden Dienst der Einheit eine Fachkraft zur Quote, wird die Fachkraft zuerst vorgeschlagen", () => {
    /* WB2: Früh b0 (keine Fachkraft), Nacht b2 und b3 (nur b3 Fachkraft): b3 fehlt in der Früh, ist aber die einzige Fachkraft der Nacht —
       sie wechselt nicht (sonst fehlte der Nacht die Quote). */
    const m = mitQuote(FREMDER_UEBERHANG, ["a0", "a3", "b3"]);
    const r = suche(m);
    expect(amTag(r).filter((v) => v.personId === "b3")).toEqual([]);
    const m2 = mitQuote({ ...FREMDER_UEBERHANG, b4: "N" }, ["a0", "a3", "b3", "b4"]);
    /* Nacht b2, b3, b4 (3 von 1; Fachkräfte b3, b4), Früh b0 (ohne Fachkraft): die Fachkraft b3 wechselt vor b2. */
    expect(kurz(suche(m2))[0]).toBe("WB2:b3:N>F");
  });
  it("keine Umsetzung lässt am betriebsweiten Dienst mehr Fachkräfte zur Quote fehlen als vorher", () => {
    for (const fk of [["a0", "a3", "b0", "b2"], ["a0", "a3", "b3"], ["a3", "b2"], []]) {
      const m = mitQuote(FREMDER_UEBERHANG, fk);
      const fehlt = (x) => mitTagesdatum(HEUTE, () => ["F", "N"].reduce((s, k) => s + fachkraftLage(x, D, k).fehlt, 0));
      let stand = m;
      for (const v of amTag(suche(m))) { const n = mit(stand, v); expect(fehlt(n), JSON.stringify(fk)).toBeLessThanOrEqual(fehlt(stand)); stand = n; }
    }
  });
});

describe("4. Konto je Einheit, Summen, Nachprüfung, Personen ohne Einsatzbereich", () => {
  it("Konto je Einheit vorher und mit allen Vorschlägen; die Summen sind die Summen der Konten", () => {
    const m = betrieb(AUSGEGLICHEN);
    const r = suche(m);
    expect(r.einheiten.map((e) => e.einheitId)).toEqual(["WB1", "WB2"]);
    for (const f of ["fehltVorher", "fehltNachher", "ueberVorher", "ueberNachher"]) expect(r.einheiten.reduce((s, e) => s + e[f], 0), f).toBe(r[f]);
    /* Am Tag D sinkt je Einheit eine fehlende und eine überzählige Besetzung; an den übrigen Tagen ist niemand eingeteilt (nur Lücken). */
    for (const e of r.einheiten) {
      expect(e.fehltVorher - e.fehltNachher).toBe(1);
      expect([e.ueberVorher, e.ueberNachher]).toEqual([1, 0]);
      expect([e.fachkraftFehltVorher, e.fachkraftFehltNachher]).toEqual([0, 0]);
    }
  });
  it("jede Zeile besteht einzeln die Nachprüfung des Planers (ohne Befund ab Achtung, kein Gesetzes- oder Muss-Befund)", () => {
    const m = betrieb(AUSGEGLICHEN);
    for (const v of amTag(suche(m))) {
      const np = mitTagesdatum(HEUTE, () => nachpruefen(ohne(m, v), mit(m, v), [{ personId: v.personId, datum: v.datum, dienstId: v.nachDienstId }], neuesVorgabenBudget()));
      expect(np).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
    }
  });
  it("Springerpool: eine Person ohne Einsatzbereich zählt in keiner Einheit und wird nicht umgesetzt", () => {
    /* WB1: Früh 1 von 2; die zweite Nacht steht beim Springer (ohne Einsatzbereich): in WB1 ist die Nacht nicht über Bedarf. */
    const r = suche(betrieb({ a0: "F", a1: "S", a2: "N", s0: "N", b0: "F", b1: "F", b2: "S", b3: "N" }));
    expect(amTag(r)).toEqual([]);
  });
  it("Ruhezeit: wer am Vortag Nachtdienst hatte, wechselt nicht in die Früh — die andere Person der Einheit wird vorgeschlagen", () => {
    const m = betrieb(FREMDER_UEBERHANG, { aendern: (x) => { x.abweichungen["b2|2027-03-09"] = "N"; } });
    expect(amTag(suche(m)).map((v) => v.personId)).toEqual(["b3"]);
  });
  it("wiederholbar: gleiche Eingabe, gleiche Liste; Grenze der Vorschläge wird gemeldet", () => {
    const m = betrieb(AUSGEGLICHEN);
    expect(JSON.stringify(suche(m))).toBe(JSON.stringify(suche(m)));
    const r = suche(m, { vorschlaege: 1 });
    expect(r.vorschlaege).toHaveLength(1);
    expect(r.unvollstaendig).toBe(true);
  });
});

describe("5. Ohne Bedarf je Einheit: wie bisher", () => {
  it("keine neuen Felder (weder `einheiten` noch `einheitId`), betriebsweite Werte", () => {
    const r = suche(betrieb(FREMDER_UEBERHANG, { mitBedarf: false }));
    expect("einheiten" in r).toBe(false);
    expect(amTag(r)).toEqual([{ personId: "a3", datum: D, vonDienstId: "N", nachDienstId: "F", grund: "ueberbesetzt",
      von: { bedarf: 2, besetzt: 3 }, nach: { bedarf: 4, besetzt: 3, fehltVorher: 1, fehltNachher: 0 }, qualifikation: false, sollVorgabe: false }]);
  });
});

describe("6. Anzeige und Oberfläche", () => {
  const m = betrieb(AUSGEGLICHEN);
  const r = suche(m);
  const a = umsetzungAnzeige(m, r);
  it("die Zeile nennt die Einheit; Begründung mit den Werten der Einheit; Hinweis „je Einheit“", () => {
    const z = a.zeilen.find((x) => x.datum === D && x.personId === "a2");
    expect(z.titel).toBe("Mi 10.03. · Test Person a2: Nachtdienst → Frühdienst (Wohnbereich 1)");
    expect(z.grund).toBe("Begründung: In Wohnbereich 1 ist Nachtdienst mit 2 von 1 über Bedarf besetzt; in Frühdienst fehlt 1 Person (1 von 2).");
    expect(z.wirkung).toBe("Wirkung: In Frühdienst fehlt danach niemand mehr; Nachtdienst bleibt mit 1 von 1 besetzt.");
    expect(a.hinweise).toContain(UMSETZEN_TEXTE.jeEinheit);
  });
  it("Konto je Einheit als Text: nur Zahlen und der Name der Einheit, keine Person", () => {
    expect(a.konten.map((k) => k.schluessel)).toEqual(["WB1", "WB2"]);
    const k1 = r.einheiten[0];
    expect(a.konten[0].text).toBe(`Wohnbereich 1: fehlende Besetzungen ${k1.fehltVorher} → ${k1.fehltNachher}, über Bedarf 1 → 0.`);
    for (const k of a.konten) expect(k.text).not.toMatch(/Person/);
    /* Unlesbares Konto: keine Zeile, kein Wurf. */
    expect(umsetzungAnzeige(m, { ...r, einheiten: [null, { einheitId: "WB1", fehltVorher: -1 }, "x"] }).konten).toEqual([]);
  });
  it("betriebsweiter Modus: Text wie bisher, kein Hinweis und kein Konto", () => {
    const m0 = betrieb(FREMDER_UEBERHANG, { mitBedarf: false });
    const a0 = umsetzungAnzeige(m0, suche(m0));
    expect(a0.zeilen[0].titel).toBe("Mi 10.03. · Test Person a3: Nachtdienst → Frühdienst");
    expect(a0.hinweise).not.toContain(UMSETZEN_TEXTE.jeEinheit);
    expect(a0.konten).toEqual([]);
  });
  it("Oberfläche: Liste „Wirkung je Einheit“ unter den Hinweisen; ohne Konto keine Liste", () => {
    const html = renderToStaticMarkup(React.createElement(PlanerUmsetzungenAnsicht, { modell: a }));
    expect(html).toContain(`aria-label="${UMSETZEN_TEXTE.konten}"`);
    expect(html).toContain("Wohnbereich 2: fehlende Besetzungen");
    expect(html).toContain("(Wohnbereich 1)");
    const ohneKonto = renderToStaticMarkup(React.createElement(PlanerUmsetzungenAnsicht, { modell: { ...a, konten: [] } }));
    expect(ohneKonto).not.toContain(`aria-label="${UMSETZEN_TEXTE.konten}"`);
    /* Ein Modell ohne das Feld (älterer Aufrufer) wirft nicht. */
    const { konten: _weg, ...alt } = a; // eslint-disable-line no-unused-vars
    expect(() => renderToStaticMarkup(React.createElement(PlanerUmsetzungenAnsicht, { modell: alt }))).not.toThrow();
  });
});
