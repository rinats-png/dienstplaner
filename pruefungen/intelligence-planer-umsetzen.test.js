/* ==========================================================================
   UMSETZUNGEN IM BESTEHENDEN PLAN — NUR ALS VORSCHLAG (Betreiberentscheidung, Planer Nr. 2)

   1. Grundfall: Nacht über Bedarf, Früh unter Bedarf — eine Umsetzung mit Begründung und Wirkung; der Betrieb bleibt unverändert.
   2. Nie von selbst und nie Vergangenes: Tage bis heute, abgeschlossene Monate, angeheftete Einteilungen, Personen außerhalb des
      Schichtdiensts, Dienste ohne festgelegten Bedarf.
   3. Regeln: Ruhezeit, Qualifikation im abgebenden Dienst, Abwesenheit, Muss-Vorgabe — keine Umsetzung, die eine Regel verletzt.
   4. Jede Zeile einzeln und alle zusammen: besteht die Nachprüfung des Planers; die Summen stimmen mit der Besetzung überein.
   5. Messläufe Januar 2027 (Pflege, Klinik): die überbesetzte Nacht deckt fehlende Früh- und Spätdienste; wiederholbar; Grenzen.
   6. Anzeige: Text je Zeile, Verwerfen, Zustände; Stand der Planung im Entwurfsmodell.
   7. Oberfläche: Abschnitt in der Fläche „Plan verbessern“; Übernehmen ruft die gewöhnliche Planänderung (kein eigener Schreibweg).
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-umsetzen.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { umsetzungenVorschlagen, UMSETZEN_GRENZE, UMSETZEN_STATUS } from "../server/lib/engine/planer-umsetzen.mjs";
import { nachpruefen, planeVorschlag } from "../server/lib/engine/planer.mjs";
import { besetzung, personTag } from "../server/lib/engine/plan.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";
import { synthetischerBetrieb, MESS_YM, MESS_HEUTE } from "../werkzeug/messung-planqualitaet.mjs";
import { UMSETZEN_TEXTE, umsetzungAnzeige, umsetzungenSuchen, umsetzenStand, umsetzungSchluessel } from "../src/lib/planer-umsetzen.js";
import { PlanerUmsetzungenAnsicht, PlanerUmsetzungen } from "../src/komponenten/planer-umsetzungen.jsx";
import { PlanerVerbessernAnsicht } from "../src/komponenten/planer-verbessern.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = "2026-11-28T10:00:00.000Z";
const YM = "2027-03", HEUTE = "2027-02-15";
const D = "2027-03-10";   // Mittwoch
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.getOwnPropertyNames(o)) deepFreeze(o[k]); } return o; };

/** Sechs Springer ohne Schichtfolge, 40 h. Bedarf Montag bis Donnerstag: Früh 2, Spät 1, Nacht 1 (sonst 0). Eingetragen nur am Tag D:
    Früh p0 (es fehlt 1), Spät p1, Nacht p2 und p3 (1 über Bedarf). An den anderen Tagen ist niemand eingeteilt: dort fehlt Besetzung,
    aber nichts ist über Bedarf — Umsetzungen gibt es nur am Tag D. */
function einTag(aendern = () => {}) {
  const m = baueLeerenBetrieb({ name: "Umsetzbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [], springer: true }));
  const bedarf = { F: 2, S: 1, N: 1 };
  for (const d of m.dienstarten) d.mindest = { mo_do: bedarf[d.id], fr: 0, sa: 0, so: 0 };
  m.abwesenheiten = [];
  m.abweichungen = { [`p0|${D}`]: "F", [`p1|${D}`]: "S", [`p2|${D}`]: "N", [`p3|${D}`]: "N" };
  aendern(m);
  return m;
}
/** Die Vorschläge des Tags D. */
const amTag = (r) => r.vorschlaege.filter((v) => v.datum === D);
const suche = (m, opt = {}) => umsetzungenVorschlagen(m, YM, { heute: HEUTE, ...opt });
const fehltAm = (m, d, heute = HEUTE) => mitTagesdatum(heute, () => Object.values(besetzung(m, d)).reduce((s, b) => s + Math.max(0, -b.diff), 0));
const mit = (m, v) => ({ ...m, abweichungen: { ...m.abweichungen, [`${v.personId}|${v.datum}`]: v.nachDienstId } });
const ohne = (m, v) => ({ ...m, abweichungen: { ...m.abweichungen, [`${v.personId}|${v.datum}`]: "-" } });
const einzelnGueltig = (m, v, heute = HEUTE) => mitTagesdatum(heute, () => nachpruefen(ohne(m, v), mit(m, v), [{ personId: v.personId, datum: v.datum, dienstId: v.nachDienstId }], neuesVorgabenBudget()));

describe("1. Grundfall: Nacht über Bedarf, Früh unter Bedarf", () => {
  it("eine Umsetzung Nacht → Früh mit Begründung und Wirkung; der Betrieb bleibt unverändert (reine Rechnung)", () => {
    const m = deepFreeze(einTag());
    const vorher = JSON.stringify(m);
    const r = suche(m);
    expect(UMSETZEN_STATUS).toContain(r.status);
    expect(r.status).toBe("ok");
    const v = amTag(r);
    expect(v).toEqual([{ personId: "p2", datum: D, vonDienstId: "N", nachDienstId: "F", grund: "ueberbesetzt",
      von: { bedarf: 1, besetzt: 2 }, nach: { bedarf: 2, besetzt: 1, fehltVorher: 1, fehltNachher: 0 }, qualifikation: false, sollVorgabe: false }]);
    expect(JSON.stringify(m)).toBe(vorher);
    /* Wirkung: am Tag D fehlt danach niemand mehr, die Nacht bleibt auf Bedarf. */
    const nach = mit(m, v[0]);
    expect(fehltAm(m, D)).toBe(1);
    expect(fehltAm(nach, D)).toBe(0);
    expect(mitTagesdatum(HEUTE, () => besetzung(nach, D).N.diff)).toBe(0);
    expect(einzelnGueltig(m, v[0])).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
  });
  it("Summen: fehlende und überzählige Besetzungen der Tage nach heute, vorher und mit allen Vorschlägen", () => {
    const m = einTag();
    const r = suche(m);
    let stand = m;
    for (const v of r.vorschlaege) stand = mit(stand, v);
    const summe = (x) => { let f = 0, u = 0; mitTagesdatum(HEUTE, () => { for (let i = 1; i <= 31; i++) for (const b of Object.values(besetzung(x, `${YM}-${String(i).padStart(2, "0")}`))) { f += Math.max(0, -b.diff); u += Math.max(0, b.diff); } }); return [f, u]; };
    expect([r.fehltVorher, r.ueberVorher]).toEqual(summe(m));
    expect([r.fehltNachher, r.ueberNachher]).toEqual(summe(stand));
    expect(r.fehltVorher - r.fehltNachher).toBe(r.vorschlaege.length);
    expect(r.ueberVorher - r.ueberNachher).toBe(r.vorschlaege.length);
  });
  it("ohne Überbesetzung oder ohne Lücke: keine Umsetzung (nie eine Lücke gegen eine andere getauscht)", () => {
    expect(amTag(suche(einTag((m) => { delete m.abweichungen[`p3|${D}`]; })))).toEqual([]);                 // Nacht genau auf Bedarf
    expect(amTag(suche(einTag((m) => { m.abweichungen[`p4|${D}`] = "F"; })))).toEqual([]);                    // Früh voll
    expect(amTag(suche(einTag((m) => { m.dienstarten.find((d) => d.id === "N").mindest.mo_do = 2; })))).toEqual([]);   // Nacht braucht beide
  });
  it("ungültige Eingaben: Status „ungueltig“, leere Liste, kein Wurf", () => {
    const m = einTag();
    for (const [a, b, c] of [[null, YM, { heute: HEUTE }], [m, "2027-13", { heute: HEUTE }], [m, YM, {}], [m, YM, { heute: "2027-02-30" }], [m, YM, null], [{ ...m, personen: "x" }, YM, { heute: HEUTE }]]) {
      const r = umsetzungenVorschlagen(a, b, c);
      expect(r.status).toBe("ungueltig");
      expect(r.vorschlaege).toEqual([]);
    }
  });
});

describe("2. Nie von selbst, nie Vergangenes, nie Gesperrtes", () => {
  it("Tage bis einschließlich heute werden nie umgesetzt; ein Monat ohne Tag nach heute: „kein-tag“", () => {
    const m = einTag();
    expect(amTag(suche(m, { heute: "2027-03-09" })).length).toBe(1);     // D ist morgen
    expect(amTag(suche(m, { heute: D }))).toEqual([]);                   // D ist heute
    expect(amTag(suche(m, { heute: "2027-03-20" }))).toEqual([]);        // D liegt zurück
    for (const heute of ["2027-03-09", D, "2027-03-20"]) for (const v of suche(m, { heute }).vorschlaege) expect(v.datum > heute).toBe(true);
    expect(suche(m, { heute: "2027-03-31" })).toMatchObject({ status: "kein-tag", vorschlaege: [] });
    expect(suche(m, { heute: "2027-06-01" })).toMatchObject({ status: "kein-tag", vorschlaege: [] });
  });
  it("abgeschlossener Monat: Status „gesperrt“, nichts vorgeschlagen", () => {
    const m = einTag((x) => { x[ABSCHLUSS_FELD] = { [YM]: { abgeschlossen: true } }; });
    expect(suche(m)).toMatchObject({ status: "gesperrt", grund: "monat_abgeschlossen", vorschlaege: [] });
  });
  it("veröffentlichter Monat: als Vorschlag erlaubt und gekennzeichnet — geändert wird nichts", () => {
    const m = deepFreeze(einTag((x) => { x.freigaben = { [YM]: { am: T0, von: "L1" } }; }));
    const r = suche(m);
    expect(r.veroeffentlicht).toBe(true);
    expect(amTag(r).length).toBe(1);
    expect(suche(einTag()).veroeffentlicht).toBe(false);
  });
  it("angeheftete Einteilung: nicht umgesetzt, die andere Person der Nacht wird vorgeschlagen; unlesbare Anheftungen: nichts", () => {
    const m = einTag((x) => { x.angeheftet = { [`p2|${D}`]: { am: T0, vonRolle: "leitung" } }; });
    expect(amTag(suche(m)).map((v) => v.personId)).toEqual(["p3"]);
    const beide = einTag((x) => { x.angeheftet = { [`p2|${D}`]: { am: T0, vonRolle: "leitung" }, [`p3|${D}`]: { am: T0, vonRolle: "planer" } }; });
    expect(amTag(suche(beide))).toEqual([]);
    expect(suche(einTag((x) => { x.angeheftet = "kaputt"; })).vorschlaege).toEqual([]);
  });
  it("Person außerhalb des Schichtdiensts und Dienst ohne festgelegten Bedarf: nicht umgesetzt", () => {
    const m = einTag((x) => { x.personen[2].imSchichtdienst = false; });
    expect(amTag(suche(m)).every((v) => v.personId !== "p2")).toBe(true);
    const offen = einTag((x) => { x.dienstarten.find((d) => d.id === "N").mindest = { mo_do: null, fr: null, sa: null, so: null }; });
    expect(mitTagesdatum(HEUTE, () => besetzung(offen, D).N.bedarfOffen)).toBe(true);
    expect(amTag(suche(offen))).toEqual([]);
    const archiv = einTag((x) => { x.dienstarten.find((d) => d.id === "F").archiviert = true; });
    expect(amTag(suche(archiv)).every((v) => v.nachDienstId !== "F")).toBe(true);
  });
});

describe("3. Regeln: keine Umsetzung, die eine Regel verletzt", () => {
  it("Ruhezeit: wer am Vortag Nachtdienst hatte (Ende 06:00), wechselt nicht in den Frühdienst (06:00); die andere Person wird vorgeschlagen", () => {
    const vortag = "2027-03-09";
    const m = einTag((x) => { x.abweichungen[`p2|${vortag}`] = "N"; });
    const v = amTag(suche(m));
    expect(v.map((x) => x.personId)).toEqual(["p3"]);
    /* Beide mit Nachtdienst am Vortag: keine Umsetzung in den Frühdienst. */
    const beide = einTag((x) => { x.abweichungen[`p2|${vortag}`] = "N"; x.abweichungen[`p3|${vortag}`] = "N"; });
    expect(amTag(suche(beide)).filter((x) => x.nachDienstId === "F")).toEqual([]);
  });
  it("mit Spätdiensten am Folgetag: es gibt Vorschläge, und jeder besteht die Nachprüfung ohne Befund ab Achtung", () => {
    const m = einTag((x) => { x.abweichungen["p2|2027-03-11"] = "S"; x.abweichungen["p3|2027-03-11"] = "S"; });
    const r = suche(m);
    expect(r.vorschlaege.length).toBeGreaterThan(0);
    for (const v of r.vorschlaege) expect(einzelnGueltig(m, v), umsetzungSchluessel(v)).toMatchObject({ durch: true, gesetz: 0 });
  });
  it("Qualifikation im abgebenden Dienst: die einzige Fachkraft der Nacht bleibt, die andere Person wechselt", () => {
    const fall = (wer) => einTag((x) => {
      const q = x.qualifikationen.find((k) => !k.nachweisPflicht) || x.qualifikationen[0];
      x.qualifikationen = x.qualifikationen.map((k) => (k.id === q.id ? { ...k, nachweisPflicht: false, harteSperre: false } : k));
      x.dienstarten.find((d) => d.id === "N").mindestQual = { [q.id]: 1 };
      x.personen[wer].qualifikationen = [q.id];
    });
    for (const [wer, andere] of [[2, "p3"], [3, "p2"]]) {
      const m = fall(wer);
      expect(mitTagesdatum(HEUTE, () => besetzung(m, D).N.qual[0]), `Fachkraft p${wer}`).toMatchObject({ noetig: 1, ist: 1, ok: true });
      const v = amTag(suche(m));
      expect(v.map((x) => x.personId), `Fachkraft p${wer}`).toEqual([andere]);
      expect(mitTagesdatum(HEUTE, () => besetzung(mit(m, v[0]), D).N.qualFehlt)).toBe(false);
    }
  });
  it("Qualifikation im aufnehmenden Dienst: wer die fehlende Qualifikation mitbringt, wird zuerst vorgeschlagen und so gekennzeichnet", () => {
    const m = einTag((x) => {
      const q = x.qualifikationen[0];
      x.qualifikationen = x.qualifikationen.map((k) => (k.id === q.id ? { ...k, nachweisPflicht: false, harteSperre: false } : k));
      x.dienstarten.find((d) => d.id === "F").mindestQual = { [q.id]: 1 };
      x.personen[3].qualifikationen = [q.id];
    });
    expect(mitTagesdatum(HEUTE, () => besetzung(m, D).F.qualFehlt)).toBe(true);
    const v = amTag(suche(m));
    expect(v.map((x) => [x.personId, x.qualifikation])).toEqual([["p3", true]]);
    expect(mitTagesdatum(HEUTE, () => besetzung(mit(m, v[0]), D).F.qualFehlt)).toBe(false);
  });
  it("Abwesenheit: eine abwesende Person steht nicht im Dienst und wird nicht umgesetzt", () => {
    const m = einTag((x) => { x.abwesenheiten = [{ id: "a1", personId: "p2", art: "urlaub", von: D, bis: D, status: "genehmigt" }]; });
    expect(amTag(suche(m)).every((v) => v.personId !== "p2")).toBe(true);
  });
  it("keine Umsetzung erzeugt einen neuen Befund der Planprüfung (Ruhezeit, Folge, Nachtfolge, Tagesgrenze, Ersatzruhe, Überlappung)", () => {
    const m = einTag((x) => { for (const d of ["2027-03-08", "2027-03-09", "2027-03-11", "2027-03-12"]) { x.abweichungen[`p2|${d}`] = "N"; x.abweichungen[`p3|${d}`] = "S"; } });
    const r = suche(m);
    const arten = (x) => mitTagesdatum(HEUTE, () => pruefen(x, `${YM}-01`, `${YM}-31`).filter((b) => ["ruhezeit", "folge", "nachtfolge", "tagesgrenze", "ersatzruhe", "ueberlappung"].includes(b.art)).map((b) => b.id).sort());
    const vorher = new Set(arten(m));
    let stand = m;
    for (const v of r.vorschlaege) {
      expect(arten(mit(m, v)).filter((id) => !vorher.has(id)), `einzeln ${umsetzungSchluessel(v)}`).toEqual([]);
      stand = mit(stand, v);
    }
    expect(arten(stand).filter((id) => !vorher.has(id)), "alle zusammen").toEqual([]);
  });
});

describe("4. Jede Zeile einzeln und alle zusammen", () => {
  it("zwei Lücken, zwei Überzählige: beide Umsetzungen bestehen einzeln und zusammen; nie mehr Umsetzungen als Überzählige", () => {
    const m = einTag((x) => { x.abweichungen[`p4|${D}`] = "N"; delete x.abweichungen[`p1|${D}`]; });   // Nacht 3 von 1, Früh 1 von 2, Spät 0 von 1
    const r = suche(m);
    const v = amTag(r);
    expect(v.length).toBe(2);
    expect(new Set(v.map((x) => x.personId)).size).toBe(2);
    expect(v.map((x) => x.nachDienstId).sort()).toEqual(["F", "S"]);
    for (const x of v) { expect(einzelnGueltig(m, x).durch).toBe(true); expect(fehltAm(mit(m, x), D)).toBe(fehltAm(m, D) - 1); }
    const beide = mit(mit(m, v[0]), v[1]);
    expect(fehltAm(beide, D)).toBe(0);
    expect(mitTagesdatum(HEUTE, () => besetzung(beide, D).N.diff)).toBe(0);
  });
  it("mehr Lücken als Überzählige: der abgebende Dienst fällt nie unter Bedarf", () => {
    const m = einTag((x) => { delete x.abweichungen[`p0|${D}`]; delete x.abweichungen[`p1|${D}`]; });   // Früh 0 von 2, Spät 0 von 1, Nacht 2 von 1
    const v = amTag(suche(m));
    expect(v.length).toBe(1);
    expect(v[0].nachDienstId).toBe("F");   // die größte Lücke zuerst
    expect(mitTagesdatum(HEUTE, () => besetzung(mit(m, v[0]), D).N.diff)).toBe(0);
  });
  it("Grenzen: mit der Grenze der Vorschläge bricht die Suche ab und sagt es (unvollstaendig)", () => {
    const m = einTag((x) => { x.abweichungen[`p4|${D}`] = "N"; delete x.abweichungen[`p1|${D}`]; });
    const r = suche(m, { vorschlaege: 1 });
    expect(r.vorschlaege.length).toBe(1);
    expect(r.unvollstaendig).toBe(true);
    expect(suche(m, { pruefungen: 0 })).toMatchObject({ vorschlaege: [], unvollstaendig: true });
    expect(suche(m).unvollstaendig).toBe(false);
    expect(UMSETZEN_GRENZE).toEqual({ vorschlaege: 60, pruefungen: 400 });
    /* Grenzen lassen sich nur senken. */
    expect(suche(m, { vorschlaege: 100000 }).vorschlaege.length).toBeLessThanOrEqual(UMSETZEN_GRENZE.vorschlaege);
  });
});

describe("5. Messläufe Januar 2027 mit Schichtfolge (Pflege, Klinik): überbesetzte Nacht deckt fehlende Früh- und Spätdienste", () => {
  for (const [art, mindestens] of [["pflege", 10], ["klinik", 20]]) {
    it(`${art}: Umsetzungen senken fehlende und überzählige Besetzungen; jede Zeile einzeln gültig; wiederholbar; Betrieb unverändert`, () => {
      const m = synthetischerBetrieb(art, {});
      const vorher = JSON.stringify(m.abweichungen);
      const r = umsetzungenVorschlagen(m, MESS_YM, { heute: MESS_HEUTE });
      expect(r.status).toBe("ok");
      expect(r.vorschlaege.length).toBeGreaterThanOrEqual(mindestens);
      expect(r.fehltVorher - r.fehltNachher).toBe(r.vorschlaege.length);
      expect(r.ueberVorher - r.ueberNachher).toBe(r.vorschlaege.length);
      expect(JSON.stringify(m.abweichungen)).toBe(vorher);
      expect(umsetzungenVorschlagen(m, MESS_YM, { heute: MESS_HEUTE })).toEqual(r);
      const nacht = m.dienstarten.find((d) => /nacht/i.test(d.name));
      if (nacht) expect(r.vorschlaege.filter((v) => v.vonDienstId === nacht.id).length).toBeGreaterThan(r.vorschlaege.length / 2);
      let stand = m;
      for (const v of r.vorschlaege) {
        expect(v.datum > MESS_HEUTE).toBe(true);
        expect(einzelnGueltig(m, v, MESS_HEUTE), umsetzungSchluessel(v)).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
        expect(fehltAm(mit(m, v), v.datum, MESS_HEUTE)).toBe(fehltAm(m, v.datum, MESS_HEUTE) - 1);
        expect(mitTagesdatum(MESS_HEUTE, () => personTag(m, m.personen.find((p) => String(p.id) === v.personId), v.datum).dienstId)).toBe(v.vonDienstId);
        stand = mit(stand, v);
      }
      /* Alle zusammen: in keinem Dienst an keinem Tag fehlt mehr als vorher. */
      mitTagesdatum(MESS_HEUTE, () => {
        for (let i = 1; i <= 31; i++) {
          const d = `${MESS_YM}-${String(i).padStart(2, "0")}`, a = besetzung(m, d), b = besetzung(stand, d);
          for (const k of Object.keys(a)) expect(Math.max(0, -b[k].diff), `${d} ${k}`).toBeLessThanOrEqual(Math.max(0, -a[k].diff));
        }
      });
    }, 120000);
  }
  it("pflege: nach den Umsetzungen lässt der Planvorschlag weniger Lücken als ohne sie", () => {
    const m = synthetischerBetrieb("pflege", {});
    const r = umsetzungenVorschlagen(m, MESS_YM, { heute: MESS_HEUTE });
    let stand = m;
    for (const v of r.vorschlaege) stand = mit(stand, v);
    const offen = (x) => mitTagesdatum(MESS_HEUTE, () => {
      const p = planeVorschlag(x, MESS_YM, { freigabe: true, sollOrientiert: true });
      expect(p.status).toBe("ok");
      const s = { ...x, abweichungen: p.abweichungen };
      let n = 0;
      for (let i = 1; i <= 31; i++) for (const b of Object.values(besetzung(s, `${MESS_YM}-${String(i).padStart(2, "0")}`))) n += Math.max(0, -b.diff);
      return n;
    });
    expect(offen(stand)).toBeLessThan(offen(m));
  }, 120000);
});

describe("6. Anzeige", () => {
  it("je Zeile Wer, Wann, Von → Nach, Begründung und Wirkung; Summe; Verwerfen nimmt die Zeile aus der Liste", () => {
    const m = einTag();
    const r = suche(m);
    const a = umsetzungAnzeige(m, r);
    expect(a.zustand).toBe("liste");
    const z = a.zeilen.find((x) => x.datum === D);
    expect(z).toMatchObject({ personId: "p2", datum: D, nachDienstId: "F", schluessel: `p2|${D}|N|F` });
    expect(z.titel).toBe("Mi 10.03. · Test Person2: Nachtdienst → Frühdienst");
    expect(z.grund).toBe("Begründung: Nachtdienst ist mit 2 von 1 über Bedarf besetzt; in Frühdienst fehlt 1 Person (1 von 2).");
    expect(z.wirkung).toBe("Wirkung: In Frühdienst fehlt danach niemand mehr; Nachtdienst bleibt mit 1 von 1 besetzt.");
    expect(a.summe).toContain(`von ${r.fehltVorher} auf ${r.fehltNachher}`);
    const weg = umsetzungAnzeige(m, r, r.vorschlaege.map(umsetzungSchluessel));
    expect(weg.zeilen).toEqual([]);
    expect(weg.text).toBe(UMSETZEN_TEXTE.alleVerworfen);
  });
  it("Zustände: keine, gesperrt, kein Tag, ungültig, veröffentlicht, unvollständig", () => {
    const m = einTag();
    expect(umsetzungAnzeige(m, suche(einTag((x) => { x.abweichungen = {}; x.dienstarten.forEach((d) => { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; }); })))).toMatchObject({ zustand: "keine", text: UMSETZEN_TEXTE.keine, zeilen: [] });
    expect(umsetzungAnzeige(m, suche(einTag((x) => { x[ABSCHLUSS_FELD] = { [YM]: { abgeschlossen: true } }; })))).toMatchObject({ zustand: "gesperrt", text: UMSETZEN_TEXTE.gesperrt });
    expect(umsetzungAnzeige(m, suche(m, { heute: "2027-03-31" }))).toMatchObject({ zustand: "kein-tag", text: UMSETZEN_TEXTE.keinTag });
    for (const kaputt of [null, {}, { status: "ungueltig", vorschlaege: [] }, "x"]) expect(umsetzungAnzeige(m, kaputt)).toMatchObject({ zustand: "ungueltig", text: UMSETZEN_TEXTE.ungueltig, zeilen: [] });
    expect(umsetzungAnzeige(m, suche(einTag((x) => { x.freigaben = { [YM]: { am: T0, von: "L1" } }; }))).hinweise).toContain(UMSETZEN_TEXTE.veroeffentlicht);
    expect(umsetzungAnzeige(m, suche(m, { vorschlaege: 0 })).hinweise).toContain(UMSETZEN_TEXTE.unvollstaendig);
  });
  it("Stand der Planung: im Entwurfsmodell veröffentlicht ⊕ Entwurf — eine in den Entwurf übernommene Umsetzung wird nicht erneut vorgeschlagen", () => {
    const jetzt = new Date("2027-02-15T10:00:00.000Z");
    const m = einTag();
    const erst = umsetzungenSuchen(m, YM, jetzt);
    expect(amTag(erst).map((v) => v.personId)).toEqual(["p2"]);
    /* Ohne Entwurfsmodell: der Plan selbst. */
    expect(umsetzenStand(m, YM)).toBe(m);
    /* Mit Entwurfsmodell und Entwurfszelle der Umsetzung: der veröffentlichte Plan bleibt, die Suche sieht den Entwurf. */
    const e = { ...m, einstellungen: { ...m.einstellungen, entwurfsmodell: { aktiv: true } }, entwurfAbweichungen: { [`p2|${D}`]: { wert: "F", basis: "N" } } };
    expect(e.abweichungen[`p2|${D}`]).toBe("N");
    expect(umsetzenStand(e, YM).abweichungen[`p2|${D}`]).toBe("F");
    expect(amTag(umsetzungenSuchen(e, YM, jetzt))).toEqual([]);
    /* Schalter aus (nur Prüfung): die Entwurfszellen zählen nicht. */
    expect(umsetzenStand(e, YM, false)).toBe(e);
  });
  it("nach der Übernahme als Planänderung (Zelle der Person an diesem Tag auf den neuen Dienst) ist die Zeile weg und die Lücke geschlossen", () => {
    const jetzt = new Date("2027-02-15T10:00:00.000Z");
    const m = einTag();
    const z = umsetzungAnzeige(m, umsetzungenSuchen(m, YM, jetzt)).zeilen.find((x) => x.datum === D);
    const nach = { ...m, abweichungen: { ...m.abweichungen, [`${z.personId}|${z.datum}`]: z.nachDienstId } };   // genau das schreibt setzeAbweichung
    expect(fehltAm(nach, D)).toBe(0);
    expect(umsetzungAnzeige(nach, umsetzungenSuchen(nach, YM, jetzt)).zeilen.filter((x) => x.datum === D)).toEqual([]);
  });
});

describe("7. Oberfläche: Abschnitt in der Fläche „Plan verbessern“", () => {
  const m = einTag();
  const modell = umsetzungAnzeige(m, suche(m));
  const zeige = (p) => renderToStaticMarkup(React.createElement(PlanerUmsetzungenAnsicht, p));
  it("vor der Suche: Hinweis und Knopf; nichts gerechnet, keine Liste", () => {
    const h = zeige({});
    expect(h).toContain('data-testid="planer-umsetzungen"');
    expect(h).toContain(`<h3>${UMSETZEN_TEXTE.titel}</h3>`);
    expect(h).toContain(UMSETZEN_TEXTE.hinweis);
    expect(h).toContain(UMSETZEN_TEXTE.suchen);
    expect(h).not.toContain(UMSETZEN_TEXTE.liste);
    expect(h).not.toContain("Übernehmen: ");
    /* Der Abschnitt mit Zustand rechnet vor dem Klick nichts. */
    const mitZustand = renderToStaticMarkup(React.createElement(PlanerUmsetzungen, { m, ym: YM, akt: { setzeAbweichung: () => { throw new Error("nie beim Rendern"); } } }));
    expect(mitZustand).toContain(UMSETZEN_TEXTE.suchen);
    expect(mitZustand).not.toContain(UMSETZEN_TEXTE.liste);
  });
  it("mit Liste: je Zeile Begründung, Wirkung, Übernehmen und Verwerfen mit eigenem Namen; Hinweis auf den Weg der Übernahme", () => {
    const h = zeige({ modell });
    const z = modell.zeilen.find((x) => x.datum === D);
    expect(h).toContain(z.grund);
    expect(h).toContain(z.wirkung);
    expect(h).toContain(`aria-label="Übernehmen: ${z.titel}"`);
    expect(h).toContain(`aria-label="Verwerfen: ${z.titel}"`);
    expect(h).toContain(UMSETZEN_TEXTE.uebernahmeHinweis);
    expect(h).toContain(UMSETZEN_TEXTE.neu);
    expect((h.match(/aria-label="Übernehmen: /g) || []).length).toBe(modell.zeilen.length);
  });
  it("Planer im Betrieb nicht nutzbar (Grund): die Suche ist gesperrt; Rückmeldung nach der Übergabe als Status", () => {
    expect(zeige({ gesperrtGrund: "Der Planer ist ausgeschaltet." })).toMatch(/<button[^>]*disabled=""[^>]*>Umsetzungen suchen<\/button>/);
    expect(zeige({ modell, status: { ok: true, text: "Übergeben." } })).toContain('<p role="status">Übergeben.</p>');
  });
  it("eingehängt in „Plan verbessern“ (nur geöffnet); die Pins der Zeilenzahlen von monatsplan.jsx und planer-vorschlag.jsx bleiben", () => {
    const abschnitt = React.createElement(PlanerUmsetzungenAnsicht, { modell });
    const offen = renderToStaticMarkup(React.createElement(PlanerVerbessernAnsicht, { ym: YM, offen: true, zusatz: abschnitt }));
    expect(offen).toContain('data-testid="planer-umsetzungen"');
    expect(offen.indexOf('data-testid="planer-verbessern"')).toBeLessThan(offen.indexOf('data-testid="planer-umsetzungen"'));
    expect(renderToStaticMarkup(React.createElement(PlanerVerbessernAnsicht, { ym: YM, offen: false, zusatz: abschnitt }))).not.toContain("planer-umsetzungen");
    const einbau = readFileSync(path.join(WURZEL, "src/komponenten/planer-verbessern.jsx"), "utf8");
    expect(einbau).toMatch(/zusatz=\{<PlanerUmsetzungen m=\{m\} ym=\{ym\} akt=\{akt\} gesperrtGrund=\{vorschlagErstellenGrund\(z\)\} \/>\}/);
  });
  it("Schreibweg: die Rechnung schreibt nicht; Übernehmen ruft die gewöhnliche Planänderung der Zelle (setzeAbweichung), keinen eigenen Weg", () => {
    const engine = readFileSync(path.join(WURZEL, "server/lib/engine/planer-umsetzen.mjs"), "utf8");
    expect(engine).not.toMatch(/from "node:fs"|speicher|fetch\(|bestandSchreiben|protokoll\./);
    const lib = readFileSync(path.join(WURZEL, "src/lib/planer-umsetzen.js"), "utf8");
    expect(lib).not.toMatch(/speicher\.js|fetch\(|SP\./);
    const ansicht = readFileSync(path.join(WURZEL, "src/komponenten/planer-umsetzungen.jsx"), "utf8");
    expect(ansicht).toMatch(/await akt\.setzeAbweichung\(zeile\.personId, zeile\.datum, zeile\.nachDienstId\)/);
    expect(ansicht).not.toMatch(/speicher\.js|fetch\(|SP\.|style=\{\{|#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    /* Kein Server-Weg und keine Aktion eigens für Umsetzungen. */
    const aktionen = readFileSync(path.join(WURZEL, "src/lib/planer-aktionen.js"), "utf8");
    expect(aktionen).not.toMatch(/umsetz/i);
    const server = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(server).not.toMatch(/planer-umsetz/);
  });
});
