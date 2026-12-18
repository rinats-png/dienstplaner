/* ==========================================================================
   PLANER — TAGESZUORDNUNG DER SPRINGERDIENSTE (server/lib/engine/planer-einheit.mjs springerZuordnen, planer.mjs, planer-uebernahme.mjs)

   Betreiberanordnung „vollständige fachliche Springer-Zuordnung“: Der Vorschlag nennt für jeden Springerdienst die Einheit, deren Lücke der
   Springer füllt (Ergebnis `tageszuordnungen`: Person, Tag, Einheit — die Form der Einträge in `gesetzt` bleibt), und die Übernahme schreibt diese Tageszuordnung (`einsatzbereiche`) im selben Patch mit. Gemessen
   wird mit der Bereichsrechnung der Anzeige (bereich.mjs besetzungEinheit), nicht mit der Rechnung des Planers.
   1. Vorschlag: jeder Springerdienst trägt die Einheit mit der Lücke; Personen einer Einheit tragen keine; mit den Zuordnungen fehlt in der
      Bereichsrechnung nichts mehr und nichts ist über Bedarf; mehrere Einheiten, Fachkraftquote; ohne Einheitenbedarf kein Feld.
   1a. Rechner: Fachkraft dorthin, wo die Quote sie braucht; jede Zuordnung besteht Regel 1 (Gegenprobe wie in der Übernahme).
   2. Übernahme: Patch mit `einsatzbereiche` genau zu den übernommenen Springerdiensten, Rückgängig-Datensatz mit der Einheit, Protokoll nur
      mit der Zahl; eine Zuordnung, die nicht (mehr) passt, lehnt die Übernahme ab; ohne Freigabe der Tageszuordnung (Entwurfsweg) wird
      keine geschrieben.
   3. Rückgängig: nimmt Dienst und Tageszuordnung zusammen zurück; eine seitdem geänderte Zuordnung lehnt ab.
   4. Patch: `einsatzbereiche` nur zu einem Schlüssel desselben Patches, nur bekannte Einheiten, sonst nichts angewendet.
   5. Bericht: Das Konto der Einheiten rechnet mit den Zuordnungen des Vorschlags und nennt deren Zahl; der Berichtstext nennt je Springerdienst
      Tag, Person, Einheit und Grund (Namen nur aus dem eigenen Bestand, der Bericht des Servers trägt keine Person).
   Nur erfundene Daten; die Uhr steht fest (mitTagesdatum, kontext.jetzt). Aufruf: npx vitest run pruefungen/intelligence-planer-springer-zuordnung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { einheitenRechner, springerZuordnen, mitZuordnungen, zuordnungPasst } from "../server/lib/engine/planer-einheit.mjs";
import { besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { fachkraftQuoteDienste, istFachkraftQuote } from "../server/lib/engine/befunde.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { uebernahmePruefen, uebernahmeAnwenden, rueckgaengigPruefen, rueckgaengigAnwenden, patchAnwenden, vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { einsatzbereicheFehler } from "../server/lib/einsatzbereiche.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { berichtAnzeige, einheitenText, springerZuordnungZeilen } from "../src/lib/planer-bericht.js";

const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15", JETZT = "2027-02-15T10:00:00.000Z";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const satz = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Zwei Einheiten A und B und ein Springerpool SP (wie pruefungen/intelligence-planer-einheit.test.js): Frühdienst mit Bedarf je Einheit. */
function betrieb({ a = 6, b = 6, s = 2, bedarf = { A: 2, B: 2 }, mitBedarf = true, quote = null, fk = [] } = {}) {
  const m = baueLeerenBetrieb({ name: "Einheitenbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const einheit = (id, pool) => ({ id, name: `Bereich ${id}`, farbe: "#017070", versatz: 0, pool, standortId: "st1" });
  m.einheiten = [einheit("A", false), einheit("B", false), einheit("SP", true)];
  if (mitBedarf) for (const e of m.einheiten) if (!e.pool) e.bedarf = { F: satz(bedarf[e.id]) };
  const person = (id, eid, springer) => ({ id, vorname: "Test", nachname: `Person ${id}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: eid, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", springer, qualifikationen: fk.includes(id) ? ["q1"] : [] });
  m.personen = [...Array.from({ length: a }, (_, i) => person(`a${i}`, "A", false)), ...Array.from({ length: b }, (_, i) => person(`b${i}`, "B", false)),
    ...Array.from({ length: s }, (_, i) => person(`s${i}`, "SP", true))];
  const summe = bedarf.A + bedarf.B;
  m.dienstarten.forEach((d, k) => { d.mindest = satz(k === 0 ? summe : 0); });
  if (quote !== null) m.dienstarten[0].fachkraftQuote = quote;
  m.pakete = ["pflege"];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
/** Die Tageszuordnungen, die der Vorschlag nennt: { "Person|Tag": Einheit }. */
const zuordnungen = (r) => Object.fromEntries((r.tageszuordnungen || []).map((z) => [`${z.personId}|${z.datum}`, z.einheitId]));
/** Die Einheit, die der Vorschlag zu einer Einteilung nennt (oder undefined). */
const einheitVon = (r, g) => zuordnungen(r)[`${g.personId}|${g.datum}`];
/** Lage der Einheiten nach der Bereichsrechnung der Anzeige über den Monat (Frühdienst). */
const lage = (m, abweichungen, einsatzbereiche) => mitTagesdatum(HEUTE, () => {
  const stand = { ...m, abweichungen, ...(einsatzbereiche ? { einsatzbereiche: { ...(m.einsatzbereiche || {}), ...einsatzbereiche } } : {}) };
  const aus = { A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } };
  for (const d of TAGE) for (const eid of ["A", "B"]) { const x = besetzungEinheit(stand, eid, d).F; aus[eid].fehlt += Math.max(0, -x.diff); aus[eid].ueber += Math.max(0, x.diff); }
  return aus;
});
const springerDienste = (r) => r.gesetzt.filter((g) => g.personId.startsWith("s"));
const kontext = { rolle: "leitung", demo: false, jetzt: JETZT, freigabe: true, bestaetigt: true };
const mitBasis = (m, r) => ({ ...r, basis: vorschlagBasis(m, YM) });

describe("1. Vorschlag: jeder Springerdienst nennt die Einheit, deren Lücke er füllt", () => {
  it("Lücke nur in B: jeder Springerdienst trägt „B“, keine Person einer Einheit trägt eine Zuordnung; mit den Zuordnungen fehlt in der Bereichsrechnung nichts", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const sp = springerDienste(r);
    expect(sp.length).toBeGreaterThan(0);
    expect(sp.every((g) => einheitVon(r, g) === "B")).toBe(true);
    expect(r.tageszuordnungen.length).toBe(sp.length);
    expect(r.tageszuordnungen.every((z) => z.personId.startsWith("s"))).toBe(true);
    /* Ohne die Zuordnung weist die Bereichsrechnung die Springerstellen als fehlend aus, mit ihr nicht mehr — und nichts liegt über Bedarf. */
    expect(lage(m, r.abweichungen).B.fehlt).toBe(sp.length);
    expect(lage(m, r.abweichungen, zuordnungen(r))).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    /* Die Einteilungen selbst behalten ihre Form; die Zuordnung nennt nur Person, Tag und Einheit, in der Reihenfolge von `gesetzt`. */
    for (const g of r.gesetzt) expect(Object.keys(g)).toEqual(["personId", "datum", "dienstId", "art"]);
    for (const z of r.tageszuordnungen) expect(Object.keys(z)).toEqual(["personId", "datum", "einheitId"]);
    expect(r.tageszuordnungen.map((z) => `${z.personId}|${z.datum}`)).toEqual(sp.map((g) => `${g.personId}|${g.datum}`));
  });
  it("Lücken in beiden Einheiten: die Springer verteilen sich nach den Lücken; keine Einheit über Bedarf, keine Lücke bleibt, die ein Springerdienst deckt", () => {
    const m = betrieb({ a: 2, b: 2, s: 6 });
    const r = plane(m);
    const sp = springerDienste(r);
    expect(sp.length).toBeGreaterThan(10);
    expect(sp.every((g) => einheitVon(r, g) === "A" || einheitVon(r, g) === "B")).toBe(true);
    expect(new Set(sp.map((g) => einheitVon(r, g))).size).toBe(2);
    const ohne = lage(m, r.abweichungen), mit = lage(m, r.abweichungen, zuordnungen(r));
    expect(ohne.A.fehlt + ohne.B.fehlt - (mit.A.fehlt + mit.B.fehlt)).toBe(sp.length);
    expect(mit.A.ueber + mit.B.ueber).toBe(0);
    expect(mit.A.fehlt + mit.B.fehlt).toBe(r.einheiten.nachher.netto);
  });
  it("Fachkraftquote: die Fachkraft aus dem Pool geht in die Einheit, der die Fachkraft fehlt", () => {
    /* A hat Fachkräfte, B keine; der Pool stellt eine Fachkraft (s0) und eine Hilfskraft (s1). */
    const m = betrieb({ a: 6, b: 2, s: 2, quote: 0.5, fk: ["a0", "a1", "a2", "s0"] });
    const info = fachkraftQuoteDienste(m);
    expect(info.size).toBeGreaterThan(0);
    const r = plane(m);
    const sp = springerDienste(r);
    expect(sp.filter((g) => g.personId === "s0").length).toBeGreaterThan(0);
    expect(sp.every((g) => einheitVon(r, g) === "B")).toBe(true);
    const mit = lage(m, r.abweichungen, zuordnungen(r));
    expect(mit.B.ueber).toBe(0);
    expect(mit.A).toEqual({ fehlt: 0, ueber: 0 });
    expect(istFachkraftQuote(m, m.personen.find((p) => p.id === "s0"), info.get("F"))).toBe(true);
  });
  it("ohne Einheitenbedarf und ohne Springerdienst fehlt das Feld im Ergebnis; gleiche Eingabe, gleiches Ergebnis", () => {
    expect(hat(plane(betrieb({ mitBedarf: false })), "tageszuordnungen")).toBe(false);
    expect(hat(plane(betrieb()), "tageszuordnungen")).toBe(false);
    expect(JSON.stringify(plane(betrieb({ b: 2 })))).toBe(JSON.stringify(plane(betrieb({ b: 2 }))));
  });
  it("ein Springer mit Tageszuordnung im Bestand bleibt, wie er ist; der Erfüllungsbericht nimmt den Vorschlag mit Zuordnungen an", () => {
    const m = betrieb({ b: 2 });
    m.abweichungen = { [`s0|${YM}-10`]: "F" };
    m.einsatzbereiche = { [`s0|${YM}-10`]: "B" };
    const r = plane(m);
    expect(r.gesetzt.some((g) => g.personId === "s0" && g.datum === `${YM}-10`)).toBe(false);
    expect(lage(m, r.abweichungen, zuordnungen(r))).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r)).ok).toBe(true);
  });
  it("Rechner: zugeordnet wird nur in eine Einheit mit Lücke, die größte Lücke zuerst, bei Gleichstand in der Reihenfolge der Einheiten; nie über den Bedarf", () => {
    const m = betrieb({ bedarf: { A: 2, B: 3 }, s: 5 });
    const d = `${YM}-10`;
    /* A fehlt eine Person, B fehlen drei; vier Springer stehen im Dienst. */
    const stand = { ...m, abweichungen: { [`a0|${d}`]: "F", ...Object.fromEntries([0, 1, 2, 3].map((i) => [`s${i}|${d}`, "F"])) } };
    const eintraege = [0, 1, 2, 3].map((i) => ({ personId: `s${i}`, datum: d, dienstId: "F" }));
    mitTagesdatum(HEUTE, () => {
      const z = springerZuordnen(m, new Map(), einheitenRechner(m), stand, eintraege);
      expect([...z.entries()]).toEqual([[`s0|${d}`, "B"], [`s1|${d}`, "B"], [`s2|${d}`, "A"], [`s3|${d}`, "B"]]);
      expect(lage(m, stand.abweichungen, Object.fromEntries(z))).toEqual({ A: { fehlt: 30 * 2, ueber: 0 }, B: { fehlt: 30 * 3, ueber: 0 } });
      /* Steht schon ein Springer des Bestands ohne Tageszuordnung im Dienst (s4), deckt er netto eine Lücke: nur drei der vier Lücken werden zugeordnet. */
      const { [`s3|${d}`]: _s3, ...ohneS3 } = stand.abweichungen; // eslint-disable-line no-unused-vars
      const mitBestand = { ...m, abweichungen: { ...ohneS3, [`s4|${d}`]: "F" } };
      const z3 = springerZuordnen(m, new Map(), einheitenRechner(m), mitBestand, eintraege.slice(0, 3));
      expect([...z3.values()].sort()).toEqual(["A", "B", "B"]);
      /* Eine Person einer Einheit und ein Dienst ohne Bedarf je Einheit bekommen nie eine Zuordnung. */
      expect(springerZuordnen(m, new Map(), einheitenRechner(m), stand, [{ personId: "a0", datum: d, dienstId: "F" }]).size).toBe(0);
      const spaet = { ...m, abweichungen: { [`s0|${d}`]: "S" } };
      expect(springerZuordnen(m, new Map(), einheitenRechner(m), spaet, [{ personId: "s0", datum: d, dienstId: "S" }]).size).toBe(0);
    });
  });
});

describe("1a. Rechner: Fachkraft zur Quote, Gegenprobe mit Regel 1", () => {
  it("mit wirkender Quote geht die Fachkraft aus dem Pool in die Einheit, der bis zur Quote eine fehlt, die Hilfskraft in die andere", () => {
    const m = betrieb({ quote: 0.5, fk: ["a0", "s1"] });
    const d = `${YM}-10`;
    /* A: eine Fachkraft da, ein Platz frei (Quote erfüllt). B: eine Hilfskraft da, ein Platz frei — und der braucht die Fachkraft. */
    const stand = { ...m, abweichungen: { [`a0|${d}`]: "F", [`b0|${d}`]: "F", [`s0|${d}`]: "F", [`s1|${d}`]: "F" } };
    mitTagesdatum(HEUTE, () => {
      const info = fachkraftQuoteDienste(m);
      const z = springerZuordnen(m, info, einheitenRechner(m, info), stand, [{ personId: "s0", datum: d, dienstId: "F" }, { personId: "s1", datum: d, dienstId: "F" }]);
      expect(Object.fromEntries(z)).toEqual({ [`s1|${d}`]: "B", [`s0|${d}`]: "A" });
    });
  });
  it("jede Zuordnung besteht Regel 1 (dieselbe Prüfung wie in der Übernahme) — auch wenn mehr Springer im Dienst stehen, als den Einheiten fehlen", () => {
    const m = betrieb({ bedarf: { A: 2, B: 3 }, s: 6 });
    const d = `${YM}-10`;
    for (const n of [2, 4, 5, 6]) {
      const ids = Array.from({ length: n }, (_, i) => `s${i}`);
      const stand = { ...m, abweichungen: { [`a0|${d}`]: "F", ...Object.fromEntries(ids.map((id) => [`${id}|${d}`, "F"])) } };
      mitTagesdatum(HEUTE, () => {
        const z = springerZuordnen(m, new Map(), einheitenRechner(m), stand, ids.map((id) => ({ personId: id, datum: d, dienstId: "F" })));
        if (n <= 4) expect(z.size, String(n)).toBe(n);
        const mZ = mitZuordnungen(m, z), RZ = einheitenRechner(mZ);
        for (const k of z.keys()) {
          const ohne = { ...mZ, abweichungen: { ...stand.abweichungen, [k]: "-" } };
          expect(zuordnungPasst(RZ, ohne, m.personen.find((p) => p.id === k.split("|")[0]), d, "F"), `${n} ${k}`).toBe(true);
        }
        /* Nie über den Bedarf einer Einheit. */
        const mit = { ...mZ, abweichungen: stand.abweichungen };
        for (const eid of ["A", "B"]) expect(besetzungEinheit(mit, eid, d).F.diff, `${n} ${eid}`).toBeLessThanOrEqual(0);
      });
    }
  });
});

describe("2. Übernahme: die Tageszuordnung geht im selben Patch mit", () => {
  const fall = () => { const m = betrieb({ b: 2 }); const r = plane(m); return { m, r, v: mitBasis(m, r), sp: springerDienste(r) }; };
  it("Patch, Rückgängig-Datensatz und Protokoll: Zuordnungen genau zu den übernommenen Springerdiensten; Änderungseinträge wie bisher", () => {
    const { m, r, v, sp } = fall();
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, r.gesetzt, kontext));
    expect(u.ok).toBe(true);
    expect(Object.keys(u.patch).sort()).toEqual(["abweichungen", "einsatzbereiche"]);
    expect(u.patch.einsatzbereiche).toEqual(zuordnungen(r));
    expect(Object.keys(u.patch.abweichungen).length).toBe(r.gesetzt.length);
    expect(u.rueckgaengig.eintraege.filter((e) => hat(e, "einheit")).map((e) => [e.schluessel, e.einheit]).sort()).toEqual(Object.entries(zuordnungen(r)).sort());
    expect(u.protokoll).toMatchObject({ modul: "planer", anzahl: r.gesetzt.length, tageszuordnungen: sp.length });
    /* Protokoll und Änderungseinträge nennen weder Einheit noch Person|Tag zur Zuordnung. */
    expect(JSON.stringify(u.protokoll)).not.toMatch(/\|/);
    expect(u.aenderungen.every((x) => !hat(x, "einheitId") && !hat(x, "einheit"))).toBe(true);
    /* Angewendet: die Bereichsrechnung zeigt je Einheit nichts Fehlendes; der Betrieb besteht die Prüfung der Tageszuordnungen. */
    const pa = patchAnwenden(m, u.patch);
    expect(pa.ok).toBe(true);
    expect(pa.mandant.einsatzbereiche).toEqual(zuordnungen(r));
    expect(hat(m, "einsatzbereiche")).toBe(false);   // die Eingabe bleibt unverändert
    expect(lage(pa.mandant, pa.mandant.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(einsatzbereicheFehler(pa.mandant, m, { jetzt: new Date(JETZT).getTime() })).toBeNull();
  });
  it("Teilauswahl: nur die gewählten Springerdienste bekommen eine Zuordnung; ohne Springer in der Auswahl bleibt der Patch bei `abweichungen`", () => {
    const { m, r, v, sp } = fall();
    const einer = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, [sp[0]], kontext));
    expect(einer.ok).toBe(true);
    expect(einer.patch.einsatzbereiche).toEqual({ [`${sp[0].personId}|${sp[0].datum}`]: "B" });
    const ohne = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, r.gesetzt.filter((g) => !g.personId.startsWith("s")), kontext));
    expect(ohne.ok).toBe(true);
    expect(Object.keys(ohne.patch)).toEqual(["abweichungen"]);
    expect(hat(ohne.protokoll, "tageszuordnungen")).toBe(false);
  });
  it("die Einheit kommt aus dem Vorschlag, nie aus der Auswahl; ein Vorschlag ohne Zuordnung wird wie bisher übernommen", () => {
    const { m, r, v, sp } = fall();
    const falsch = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, [{ ...sp[0], einheitId: "A" }], kontext));
    expect(falsch.patch.einsatzbereiche).toEqual({ [`${sp[0].personId}|${sp[0].datum}`]: "B" });
    const { tageszuordnungen: _weg, ...alt } = v; // eslint-disable-line no-unused-vars
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, alt, alt.gesetzt, kontext));
    expect(u.ok).toBe(true);
    expect(Object.keys(u.patch)).toEqual(["abweichungen"]);
  });
  it("eine Zuordnung, die nicht passt, lehnt die ganze Übernahme ab: Einheit ohne Lücke, unbekannte Einheit, Pool, Marker, Person einer Einheit", () => {
    const { m, r, v, sp } = fall();
    /** Der Vorschlag mit genau dieser (falschen) Zuordnung am Eintrag `index`. */
    const mit = (index, einheitId) => { const g = r.gesetzt[index];
      return { ...v, tageszuordnungen: [...v.tageszuordnungen.filter((z) => !(z.personId === g.personId && z.datum === g.datum)), { personId: g.personId, datum: g.datum, einheitId }] }; };
    const iSp = r.gesetzt.indexOf(sp[0]), iB = r.gesetzt.findIndex((g) => g.personId.startsWith("b"));
    for (const [index, einheitId] of [[iSp, "A"], [iSp, "X9"], [iSp, "SP"], [iSp, "~andere-einheit"], [iSp, 7], [iSp, ""], [iB, "B"], [iB, "A"]]) {
      const vx = mit(index, einheitId);
      const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, vx, vx.gesetzt, kontext));
      expect(u.ok, `${index} ${einheitId}`).toBe(false);
      expect(u.grund).toBe("eintrag-abgelehnt");
      expect(u.abgelehnt).toEqual([{ index, grund: "einheit-zuordnung" }]);
    }
    /* Prüfung allein (ohne Bestätigung) urteilt gleich. */
    const vx = mit(iSp, "A");
    expect(mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, vx, vx.gesetzt, { ...kontext, bestaetigt: false })).grund).toBe("eintrag-abgelehnt");
  });
  it("ein Vorschlag mit einer Zuordnung zu einem nicht gesetzten Schlüssel, einer doppelten oder in falscher Form ist ungültig", () => {
    const { m, r, v, sp } = fall();
    const z0 = v.tageszuordnungen[0];
    for (const liste of [[...v.tageszuordnungen, { personId: "s0", datum: "2027-04-01", einheitId: "B" }], [...v.tageszuordnungen, { ...z0 }], [null], "B", { [`${sp[0].personId}|${sp[0].datum}`]: "B" },
      [...v.tageszuordnungen, ...r.gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, einheitId: "B" }))]])
      expect(mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, { ...v, tageszuordnungen: liste }, r.gesetzt, kontext)), JSON.stringify(liste).slice(0, 80)).toEqual({ ok: false, grund: "vorschlag-ungueltig" });
  });
  it("mehr Springer derselben Einheit zugeordnet, als ihr fehlen: abgelehnt (nie über den Bedarf)", () => {
    const m = betrieb({ a: 2, b: 2, s: 6 });
    const r = plane(m);
    const d = TAGE.find((t) => new Set(r.tageszuordnungen.filter((z) => z.datum === t).map((z) => z.einheitId)).size === 2);
    expect(d).toBeDefined();
    const vx = { ...mitBasis(m, r), tageszuordnungen: r.tageszuordnungen.map((z) => (z.datum === d ? { ...z, einheitId: "A" } : z)) };
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, vx, vx.gesetzt, kontext));
    expect(u.ok).toBe(false);
    expect(u.abgelehnt.length).toBeGreaterThan(0);
    expect(u.abgelehnt.every((x) => x.grund === "einheit-zuordnung" && vx.gesetzt[x.index].datum === d)).toBe(true);
  });
  it("Rechte unverändert: Schichtverantwortung, Betriebsrat, Beschäftigte und Demo übernehmen nie — auch nicht mit Zuordnung", () => {
    const { m, r, v } = fall();
    for (const k of [{ rolle: "subplaner" }, { rolle: "betriebsrat" }, { rolle: "mitarbeiter" }, { rolle: "kunde" }, { demo: true }])
      expect(mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, r.gesetzt, { ...kontext, ...k })).grund).toBe("keine-berechtigung");
    expect(mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, r.gesetzt, { ...kontext, bestaetigt: false })).grund).toBe("bestaetigung-fehlt");
  });
  it("ohne Freigabe der Tageszuordnung (`kontext.tageszuordnung: false`, Entwurfsweg) wird der Dienst übernommen, aber keine Zuordnung geschrieben", () => {
    const { m, r, v } = fall();
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, v, r.gesetzt, { ...kontext, tageszuordnung: false }));
    expect(u.ok).toBe(true);
    expect(Object.keys(u.patch)).toEqual(["abweichungen"]);
    expect(u.rueckgaengig.eintraege.some((e) => hat(e, "einheit"))).toBe(false);
    expect(hat(u.protokoll, "tageszuordnungen")).toBe(false);
  });
});

describe("3. Rückgängig nimmt Dienst und Tageszuordnung zusammen zurück", () => {
  const uebernommen = () => {
    const m = betrieb({ b: 2 }); const r = plane(m);
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, mitBasis(m, r), r.gesetzt, kontext));
    return { m, r, u, nach: patchAnwenden(m, u.patch).mandant };
  };
  it("der Patch der Rücknahme entfernt genau die geschriebenen Zuordnungen; danach steht der Betrieb wie vorher", () => {
    const { m, r, u, nach } = uebernommen();
    const z = mitTagesdatum(HEUTE, () => rueckgaengigAnwenden(nach, YM, u.rueckgaengig, kontext));
    expect(z.ok).toBe(true);
    expect(z.patch.einsatzbereiche).toEqual(Object.fromEntries(Object.keys(zuordnungen(r)).map((k) => [k, null])));
    const zurueck = patchAnwenden(nach, z.patch);
    expect(zurueck.ok).toBe(true);
    expect(zurueck.mandant.abweichungen).toEqual(m.abweichungen);
    expect(zurueck.mandant.einsatzbereiche).toEqual({});
    expect(vorschlagBasis(zurueck.mandant, YM)).toBe(vorschlagBasis(m, YM));
  });
  it("eine fremde Tageszuordnung bleibt bei Übernahme und Rücknahme unberührt", () => {
    const m = betrieb({ b: 2 });
    m.einsatzbereiche = { [`a0|${YM}-05`]: "B" };
    const r = plane(m);
    const u = mitTagesdatum(HEUTE, () => uebernahmeAnwenden(m, YM, mitBasis(m, r), r.gesetzt, kontext));
    expect(u.ok).toBe(true);
    const nach = patchAnwenden(m, u.patch).mandant;
    expect(nach.einsatzbereiche[`a0|${YM}-05`]).toBe("B");
    const z = mitTagesdatum(HEUTE, () => rueckgaengigAnwenden(nach, YM, u.rueckgaengig, kontext));
    expect(patchAnwenden(nach, z.patch).mandant.einsatzbereiche).toEqual({ [`a0|${YM}-05`]: "B" });
  });
  it("seit der Übernahme geänderte oder entfernte Zuordnung: `seit-uebernahme-geaendert`, nichts wird zurückgenommen", () => {
    const { r, u, nach } = uebernommen();
    const k = Object.keys(zuordnungen(r))[0];
    const index = u.rueckgaengig.eintraege.findIndex((e) => e.schluessel === k);
    for (const wert of ["A", undefined]) {
      const e = { ...nach.einsatzbereiche };
      if (wert === undefined) delete e[k]; else e[k] = wert;
      const z = mitTagesdatum(HEUTE, () => rueckgaengigPruefen({ ...nach, einsatzbereiche: e }, YM, u.rueckgaengig, kontext));
      expect(z.ok).toBe(false);
      expect(z.abgelehnt).toEqual([{ index, grund: "seit-uebernahme-geaendert" }]);
    }
  });
  it("ein Rückgängig-Datensatz mit ungültiger Einheit gilt nicht", () => {
    const { r, u, nach } = uebernommen();
    const k = Object.keys(zuordnungen(r))[0];
    for (const einheit of ["~andere-einheit", "", 5, null, "x".repeat(121)]) {
      const satz2 = { ...u.rueckgaengig, eintraege: u.rueckgaengig.eintraege.map((e) => (e.schluessel === k ? { ...e, einheit } : e)) };
      expect(mitTagesdatum(HEUTE, () => rueckgaengigPruefen(nach, YM, satz2, kontext)).grund, String(einheit)).toBe("rueckgaengig-ungueltig");
    }
  });
});

describe("4. Patch: `einsatzbereiche` nur zusammen mit dem Dienst desselben Schlüssels", () => {
  const m = betrieb({ b: 2 });
  const k = `s0|${YM}-10`;
  it("angewendet wird nur ein Patch, dessen Zuordnungen zu Schlüsseln desselben Patches gehören und bekannte Einheiten (nie den Pool) nennen", () => {
    expect(patchAnwenden(m, { abweichungen: { [k]: "F" }, einsatzbereiche: { [k]: "B" } }).mandant.einsatzbereiche).toEqual({ [k]: "B" });
    for (const e of [{ [`s1|${YM}-10`]: "B" }, { [k]: "X9" }, { [k]: "SP" }, { [k]: "~andere-einheit" }, { [k]: 3 }, { [k]: "" }, { "__proto__|2027-03-10": "B" }, [], "B"])
      expect(patchAnwenden(m, { abweichungen: { [k]: "F" }, einsatzbereiche: e }), JSON.stringify(e)).toEqual({ ok: false, grund: "patch-ungueltig" });
    /* Andere Felder nimmt der Patch weiter nie an; `einsatzbereiche` allein auch nicht. */
    expect(patchAnwenden(m, { abweichungen: { [k]: "F" }, angeheftet: {} })).toEqual({ ok: false, grund: "patch-ungueltig" });
    expect(patchAnwenden(m, { einsatzbereiche: { [k]: "B" } })).toEqual({ ok: false, grund: "patch-ungueltig" });
    expect(patchAnwenden({ ...m, einsatzbereiche: "kaputt" }, { abweichungen: { [k]: "F" }, einsatzbereiche: { [k]: "B" } })).toEqual({ ok: false, grund: "patch-ungueltig" });
  });
  it("null entfernt die Zuordnung; ohne `einsatzbereiche` im Patch bleibt das Feld dasselbe Objekt", () => {
    const mit = { ...m, einsatzbereiche: { [k]: "B", [`a0|${YM}-05`]: "B" }, abweichungen: { [k]: "F" } };
    const weg = patchAnwenden(mit, { abweichungen: { [k]: null }, einsatzbereiche: { [k]: null } });
    expect(weg.mandant.einsatzbereiche).toEqual({ [`a0|${YM}-05`]: "B" });
    expect(mit.einsatzbereiche[k]).toBe("B");
    expect(patchAnwenden(mit, { abweichungen: { [k]: null } }).mandant.einsatzbereiche).toBe(mit.einsatzbereiche);
  });
});

describe("5. Bericht: Zuordnungen der Springerdienste verständlich genannt", () => {
  const eintraegeVon = (r) => r.gesetzt.map((g, index) => ({ index, personId: g.personId, datum: g.datum, dienstId: g.dienstId, art: g.art,
    ...(einheitVon(r, g) ? { einheitId: einheitVon(r, g) } : {}) }));
  it("das Konto im Bericht rechnet mit den Zuordnungen des Vorschlags und nennt deren Zahl; ohne Zuordnung im Ergebnis bleibt das Konto wie bisher", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const n = springerDienste(r).length;
    expect(n).toBeGreaterThan(0);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok).toBe(true);
    /* Mit den Zuordnungen fehlt in den Einheiten nichts mehr (vor der Zuordnung: n); der Bericht rechnet frisch, nicht aus dem Ergebnis. */
    expect(r.einheiten.nachher).toMatchObject({ fehlt: n, springerOhneZuordnung: n, netto: 0 });
    expect(b.zusammenfassung.einheiten).toEqual({ fehlt: 0, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 0, springerZugeordnet: n });
    const ohne = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, tageszuordnungen: undefined }));
    expect(ohne.zusammenfassung.einheiten).toMatchObject({ fehlt: n, springerOhneZuordnung: n, netto: 0 });
    expect(ohne.zusammenfassung.einheiten.springerZugeordnet).toBeUndefined();
  });
  it("unbrauchbare Zuordnungen im Ergebnis zählen nicht (Person einer Einheit, unbekannte Einheit, Pool, fremder Schlüssel, doppelt)", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const z0 = r.tageszuordnungen[0];
    const a0 = r.gesetzt.find((g) => g.personId.startsWith("b"));
    const falsch = [{ ...z0, einheitId: "X9" }, { ...z0, einheitId: "SP" }, { ...z0, einheitId: undefined }, { personId: "a0", datum: `${YM}-05`, einheitId: "A" },
      ...(a0 ? [{ personId: a0.personId, datum: a0.datum, einheitId: "B" }] : [])];
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, tageszuordnungen: [...falsch, z0, z0] }));
    expect(b.ok).toBe(true);
    expect(b.zusammenfassung.einheiten.springerZugeordnet).toBe(1);
  });
  it("die Antwort des Servers lässt die Zahl zu und trägt weder Person noch Name; der Text nennt sie", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.berichtGrund).toBeNull();
    expect(a.bericht.zusammenfassung.einheiten.springerZugeordnet).toBe(springerDienste(r).length);
    expect(JSON.stringify(a.bericht)).not.toMatch(/"s\d"|Person s|personId/);
    const mod = berichtAnzeige(a.bericht, null, m, YM);
    expect(mod.notizen.some((t) => /^Bedarf je Einheit: .*Springerdienste? (wird|werden) am jeweiligen Tag einer Einheit zugeordnet/.test(t))).toBe(true);
  });
  it("Text: Zahl der Zuordnungen vorn, alte Fassung ohne Zuordnung unverändert, ungültige Zahl ergibt keinen Text", () => {
    expect(einheitenText({ fehlt: 0, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 0, springerZugeordnet: 1 }))
      .toBe("Bedarf je Einheit: 1 Springerdienst wird am jeweiligen Tag einer Einheit zugeordnet, in der sonst jemand fehlte; die folgenden Zahlen rechnen damit.");
    expect(einheitenText({ fehlt: 2, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 2, springerZugeordnet: 3 }))
      .toMatch(/^Bedarf je Einheit: 3 Springerdienste werden .*damit\. In den Einheiten fehlen zusammen 2 Besetzungen; 2 bleiben offen\.$/);
    for (const falsch of [-1, "3", 1.5, null]) expect(einheitenText({ fehlt: 1, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 1, springerZugeordnet: falsch })).toBeNull();
  });
  it("Zeilen: Tag, Person, Dienst, Einheit und Grund aus dem eigenen Bestand; Einträge ohne Zuordnung und unbekannte Einheiten fehlen", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const ein = eintraegeVon(r);
    const zeilen = springerZuordnungZeilen(m, ein);
    expect(zeilen.length).toBe(springerDienste(r).length);
    const g = springerDienste(r)[0];
    const d = g.datum;
    expect(zeilen.some((t) => t.includes(`${d.slice(8, 10)}.${d.slice(5, 7)}.`) && t.includes(`Test Person ${g.personId}`) && t.includes("→ Bereich B") && t.includes("sonst eine Besetzung oder eine Fachkraft"))).toBe(true);
    expect(springerZuordnungZeilen(m, ein.map((e) => ({ ...e, einheitId: "X9" })))).toEqual([]);
    expect(springerZuordnungZeilen(m, ein.map(({ einheitId, ...e }) => e))).toEqual([]);
    for (const kaputt of [null, undefined, "x", [null, 3]]) expect(springerZuordnungZeilen(m, kaputt)).toEqual([]);
    /* Anzeigeform: mit den Einträgen erscheinen die Zeilen, ohne nicht. */
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    const mit = berichtAnzeige(a.bericht, null, m, YM, ein).notizen;
    expect(mit.slice(-zeilen.length)).toEqual(zeilen);
    expect(mit[mit.length - zeilen.length - 1]).toMatch(/^Springer in den Einheiten: .*veröffentlichte Pläne ändert der Vorschlag nicht\.$/);
    expect(berichtAnzeige(a.bericht, null, m, YM).notizen.some((t) => t.startsWith("Springer in den Einheiten"))).toBe(false);
  });
});
