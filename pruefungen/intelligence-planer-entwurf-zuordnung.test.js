/* ==========================================================================
   PLANER IM ENTWURFSWEG — TAGESZUORDNUNG DER SPRINGERDIENSTE ALS VORSCHLAG (entwurfsmodell.mjs, planer-entwurfsziel.mjs, sicht.mjs, auskunft.mjs)

   Betreiberentscheidung 17.12.: Umsetzungen im bestehenden Plan nur als Vorschlag, veröffentlichte Pläne werden nie eigenmächtig geändert. Im Monat mit
   Version legt die Übernahme eines Vorschlags die Zuordnung eines Springerdiensts zu einer Einheit deshalb nicht in `einsatzbereiche`, sondern als
   `einheit` an die Entwurfszelle; erst die Veröffentlichung des Entwurfs schreibt sie mit.
   1. Form: `einheit` nur zu einem Dienst, Text ohne „~“, höchstens 120 Zeichen; Zellen ohne `einheit` und ihre Hashes bleiben wie bisher.
   2. Sicht „veröffentlicht ⊕ Entwurf“: der Planer sieht die Zuordnung; ohne solche Zelle bleibt `einsatzbereiche` dasselbe Objekt (oder fehlt).
   3. Schreiben (patchInEntwurf): Zuordnung nur zu Schlüsseln des Patches und zu Einheiten des Betriebs; `null` (Rücknahme) heißt keine; ein Entwurf wird nie
      unbemerkt ein anderer (Hash).
   4. Lesen: die Schichtverantwortung sieht nur die Zuordnung zu ihrer eigenen Einheit; die Selbstauskunft nennt die eigene.
   Der Weg über Vorschlag, Übernahme, Rücknahme und Veröffentlichung: intelligence-planer-springer-zuordnung-aktion.test.js (5, 6).
   Nur erfundene Daten. Aufruf: npx vitest run pruefungen/intelligence-planer-entwurf-zuordnung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { pruefeEntwurfsmodell, entwurfZellenHash, entwurfUeberlagert } from "../server/lib/entwurfsmodell.mjs";
import { patchInEntwurf, entwurfGrundlage } from "../server/lib/planer-entwurfsziel.mjs";
import { entwurfLesesicht, schichtKontext } from "../server/lib/sicht.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { sha256Hex } from "../server/lib/monatsabschluss.mjs";

const YM = "2099-05";
const TAG = "2099-05-12";
const HEUTE = "2099-05-10";
const AM = "2099-05-01T08:00:00Z";
const zelle = (wert, basis, extra = {}) => ({ wert, basis, herkunft: "centric-vorschlag", am: AM, von: "p1", ...extra });
const person = (id, rolle = "mitarbeiter", einheit = "e1", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const betrieb = (zellen = {}, extra = {}) => ({ id: "m1", name: "Haus",
  einheiten: [{ id: "e1", name: "WB1" }, { id: "e2", name: "WB2" }, { id: "pool", name: "Springer", pool: true }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  personen: [person("a1"), person("sp", "mitarbeiter", "pool", { springer: true }), person("s1", "subplaner"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } }, entwurfAbweichungen: zellen, ...extra });
const kopf = (m) => ({ ...m, entwuerfe: { [YM]: { status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m, YM), geaendertAm: AM, zurPruefung: null } } });
const k = `sp|${TAG}`;

describe("1. Form der Zelle", () => {
  it("`einheit` zu einem Dienst ist gültig; ohne `einheit` bleibt alles wie bisher", () => {
    expect(pruefeEntwurfsmodell(betrieb({ [k]: zelle("F", "-", { einheit: "e2" }) }))).toBeNull();
    expect(pruefeEntwurfsmodell(betrieb({ [k]: zelle("F", "-") }))).toBeNull();
  });
  it("ungültig: keine Zeichenkette, leer, zu lang, Marker „~“, ohne Dienst (frei, null)", () => {
    for (const einheit of [5, null, "", "x".repeat(121), "~andere-einheit", {}])
      expect(pruefeEntwurfsmodell(betrieb({ [k]: zelle("F", "-", { einheit }) })), String(einheit)).toMatch(/Einheit ungültig/);
    for (const wert of ["-", null]) expect(pruefeEntwurfsmodell(betrieb({ [k]: zelle(wert, "F", { einheit: "e2" }) })), String(wert)).toMatch(/Einheit nur zu einem Dienst/);
    expect(pruefeEntwurfsmodell(betrieb({ [k]: zelle("F", "-", { fremd: 1 }) }))).toMatch(/Felder/);
  });
  it("der Hash der Zellen bleibt für Zellen ohne `einheit` byteweise wie bisher; mit `einheit` ist er ein anderer", () => {
    const ohne = betrieb({ [k]: zelle("F", "-") });
    expect(entwurfZellenHash(ohne, YM)).toBe(`sha256:${sha256Hex(JSON.stringify([[k, "F", "-"]]))}`);
    const mit = betrieb({ [k]: zelle("F", "-", { einheit: "e2" }) });
    expect(entwurfZellenHash(mit, YM)).toBe(`sha256:${sha256Hex(JSON.stringify([[k, "F", "-", "e2"]]))}`);
    expect(entwurfZellenHash(mit, YM)).not.toBe(entwurfZellenHash(ohne, YM));
  });
});

describe("2. Sicht „veröffentlicht ⊕ Entwurf“", () => {
  it("die Zuordnung der Zelle steht in `einsatzbereiche` der Sicht; der gespeicherte Betrieb bleibt unverändert; bestehende Einträge bleiben", () => {
    const m = betrieb({ [k]: zelle("F", "-", { einheit: "e2" }) }, { einsatzbereiche: { "a1|2099-05-20": "e2" } });
    const s = entwurfUeberlagert(m, YM);
    expect(s.einsatzbereiche).toEqual({ "a1|2099-05-20": "e2", [k]: "e2" });
    expect(s.abweichungen[k]).toBe("F");
    expect(m.einsatzbereiche).toEqual({ "a1|2099-05-20": "e2" });
  });
  it("ohne Zelle mit `einheit` bleibt `einsatzbereiche` dasselbe Objekt bzw. fehlt weiter (ältere Bestände)", () => {
    const eb = { "a1|2099-05-20": "e2" };
    expect(entwurfUeberlagert(betrieb({ [k]: zelle("F", "-") }, { einsatzbereiche: eb }), YM).einsatzbereiche).toBe(eb);
    expect(entwurfUeberlagert(betrieb({ [k]: zelle("F", "-") }), YM)).not.toHaveProperty("einsatzbereiche");
  });
  it("nicht gezählt: unbekannte Einheit, Springerpool, Zelle ohne Dienst, anderer Monat", () => {
    for (const z of [zelle("F", "-", { einheit: "e9" }), zelle("F", "-", { einheit: "pool" }), zelle("X", "-", { einheit: "e2" })])
      expect(entwurfUeberlagert(betrieb({ [k]: z }), YM), JSON.stringify(z)).not.toHaveProperty("einsatzbereiche");
    expect(entwurfUeberlagert(betrieb({ [k]: zelle("F", "-", { einheit: "e2" }) }), "2099-06")).not.toHaveProperty("einsatzbereiche");
  });
  it("der Planer rechnet den Entwurf mit der Zuordnung (entwurfGrundlage)", () => {
    const m = kopf(betrieb({ [k]: zelle("F", "-", { einheit: "e2" }) }));
    expect(entwurfGrundlage(m, YM, HEUTE).sicht.einsatzbereiche).toEqual({ [k]: "e2" });
  });
});

describe("3. Schreiben in den Entwurf (patchInEntwurf)", () => {
  const roh = () => ({ ...betrieb({}), veroeffentlichung: {}, entwuerfe: {} });
  const o = { herkunft: "centric-vorschlag", am: AM, von: "p1", version: 1, heute: HEUTE };
  it("die Zuordnung zum Schlüssel des Patches wird `einheit` der neuen Zelle; der Hash trägt sie; der Betrieb behält `einsatzbereiche`", () => {
    const r = patchInEntwurf(roh(), YM, { abweichungen: { [k]: "F" }, einsatzbereiche: { [k]: "e2" } }, o);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.mandant.entwurfAbweichungen[k]).toEqual({ wert: "F", basis: "-", herkunft: "centric-vorschlag", am: AM, von: "p1", einheit: "e2" });
    expect(r.mandant.entwuerfe[YM].entwurf).toBe(entwurfZellenHash(r.mandant, YM));
    expect(r.mandant).not.toHaveProperty("einsatzbereiche");
    expect(pruefeEntwurfsmodell(r.mandant)).toBeNull();
    /* ohne Zuordnung im Patch: wie bisher ohne `einheit` */
    const ohne = patchInEntwurf(roh(), YM, { abweichungen: { [k]: "F" } }, o);
    expect(ohne.mandant.entwurfAbweichungen[k]).not.toHaveProperty("einheit");
  });
  it("`null` (Rücknahme) und der frühere Zellenstand: Zelle ohne `einheit` bzw. die frühere Zelle unverändert", () => {
    const mit = patchInEntwurf(roh(), YM, { abweichungen: { [k]: "F" }, einsatzbereiche: { [k]: "e2" } }, o);
    const weg = patchInEntwurf(mit.mandant, YM, { abweichungen: { [k]: null }, einsatzbereiche: { [k]: null } }, o);
    expect(weg.ok).toBe(true);
    expect(weg.mandant.entwurfAbweichungen).toEqual({});
    expect(weg.mandant.entwuerfe).toEqual({});
    /* Die Zelle vor dem Schreiben bleibt für die Rücknahme erhalten (`vorher`), mit ihrer Einheit. */
    const nochmal = patchInEntwurf(mit.mandant, YM, { abweichungen: { [k]: "S" } }, o);
    expect(nochmal.vorher[k]).toMatchObject({ wert: "F", einheit: "e2" });
    expect(nochmal.mandant.entwurfAbweichungen[k]).not.toHaveProperty("einheit");
  });
  it("abgewiesen: Schlüssel außerhalb des Patches, unbekannte Einheit, Springerpool, falsche Form — nichts geschrieben", () => {
    for (const e of [{ "a1|2099-05-13": "e2" }, { [k]: "e9" }, { [k]: "pool" }, { [k]: 3 }, { [k]: "" }, [], "e2"]) {
      const r = patchInEntwurf(roh(), YM, { abweichungen: { [k]: "F" }, einsatzbereiche: e }, o);
      expect(r, JSON.stringify(e)).toEqual({ ok: false, grund: "anwendung-fehlgeschlagen" });
    }
  });
  it("ein Dienst ohne Änderung gegenüber dem veröffentlichten Stand legt keine Zelle und keine Zuordnung an", () => {
    const r = patchInEntwurf({ ...roh(), abweichungen: { [k]: "F" } }, YM, { abweichungen: { [k]: "F" }, einsatzbereiche: { [k]: "e2" } }, o);
    expect(r.ok).toBe(true);
    expect(r.mandant.entwurfAbweichungen).toEqual({});
  });
});

describe("4. Lesen: Schichtverantwortung und Selbstauskunft", () => {
  const m = () => kopf(betrieb({ [`a1|${TAG}`]: zelle("F", "-", { einheit: "e1" }), [`sp|${TAG}`]: zelle("S", "-", { einheit: "e2" }) },
    { veroeffentlichung: { [YM]: { version: 1 } } }));
  const sicht = (rolle, person) => entwurfLesesicht(m(), { rolle, person, betrieb: 0, mandantId: "m1" }, true, schichtKontext(m(), { rolle, person }, "e1", HEUTE));
  it("Planung und Leitung sehen die Zuordnungen ganz", () => {
    for (const [rolle, pid] of [["planer", "p1"], ["leitung", "l1"]])
      expect(Object.fromEntries(Object.entries(sicht(rolle, pid).entwurfAbweichungen).map(([c, z]) => [c, z.einheit])), rolle).toEqual({ [`a1|${TAG}`]: "e1", [`sp|${TAG}`]: "e2" });
  });
  it("die Schichtverantwortung (Einheit e1) sieht die Zuordnung zu ihrer Einheit, die zu e2 nicht — die Zelle selbst bleibt, wie sie war", () => {
    const z = sicht("subplaner", "s1").entwurfAbweichungen;
    expect(z[`a1|${TAG}`]).toMatchObject({ wert: "F", einheit: "e1" });
    expect(JSON.stringify(z)).not.toContain('"e2"');
    /* Die Zelle des Springers bleibt (Springerpool, Fall B), nur ohne die Einheit. */
    if (z[`sp|${TAG}`]) expect(z[`sp|${TAG}`]).toEqual({ wert: "S", basis: "-", herkunft: "centric-vorschlag", am: AM, von: "p1" });
  });
  it("die Selbstauskunft nennt die Zuordnung der eigenen Entwurfszelle (nur, wenn es eine gibt)", () => {
    const mm = m();
    const a = auskunftBauen(mm, mm.personen.find((p) => p.id === "sp"), { raum: "r", erstellt: HEUTE, umfang: "selbst" });
    expect(a.entwurfszellen.map((z) => z.einheit)).toEqual(["e2"]);
    const b = auskunftBauen(betrieb({ [`sp|${TAG}`]: zelle("S", "-") }), person("sp"), { raum: "r", erstellt: HEUTE, umfang: "selbst" });
    expect(b.entwurfszellen[0]).not.toHaveProperty("einheit");
  });
});
