/* ==========================================================================
   WP-48 / B-TW1: differenzierte Konfliktauflösung der Teilspeicherung —
   reine Logik und modellbasierte Nebenläufigkeit (ohne Netz, ohne Browser)

   Entwurf: docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md (Konfliktmatrix 3,
   Teststrategie 10). Der echte Client gegen den echten Handler steht in
   pruefungen/wp48-konflikt-differenziert-echt.test.js.

   A  Konfliktmatrix je Eintrag (3.1) und je Eigenschaft (3.2), Reihenfolge
      (3.3), vorsichtiger Modus (3.4), Mehrfachänderungen (3.5),
      Unzusammenführbares → Frage je Kernfeld.
   B  Verdrahtung: 409 → mischen → mischungAnwenden auf den jüngsten
      lokalen Stand; aufloesen je Wahl; neuAufsetzen mit offener
      Eintragsfrage (nie still „meins“); vollVorbereiten; Sperre solange
      eine Zusammenführung vorgemerkt ist; Texte.
   C  Gleichlauf: persönliche Anzeigeeinstellungen sind Felder der eigenen
      Person (sicht.mjs EIGENE_PERSON; Planung/Leitung bekommen sie auch an
      fremden Personen, Nebenbefund ARCHITEKTUR 12.2) und die Person setzt sie
      selbst (rechte.mjs SELBST_FELDER, seit 12.1 vollständig).
   M  Modell: zwei Oberflächen (echter Ablauf teilweg-steuerung.js) und ein
      Fremdschreiber gegen einen simulierten Teilweg-Server (Version je
      Kernfeld, alles oder nichts, Wiederholvermerk je Kennung, verlorene
      Antworten, Fremdschreiber mitten im Speichervorgang). Feste
      Startwerte, kein Math.random, keine Uhr.
      I1 Jede Person × Eigenschaft (und jedes Anlegen/Entfernen), die eine
         Oberfläche auf dem Server ändert, ist eine eigene Absicht ihrer
         Person (Eingabe oder ausdrücklich „meins“) mit genau diesem Wert.
         Fängt B-TW1 (Mutante: MISCHBAR leer).
      I2 Nach „gespeichert“ steht jede offene Absicht auf dem Server
         (außer „fremd“ gewählt) — keine eigene Änderung geht still verloren.
      I3 Ohne weitere Störung ist nach höchstens 12 Speichervorgängen je
         Oberfläche nichts mehr ausstehend; nie „neu laden“.
   // zeit-ok: keine Uhr, keine Zeitmessung
   Aufruf: TZ=UTC npx vitest run pruefungen/wp48-konflikt-differenziert.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";
import { bezeichne } from "../src/app/feldbezeichnungen.js";
import { vollPersonSicht, PERSONENFELDER, EIGENE_EINSTELLUNGEN, VOLL_PERSON_WEG } from "../server/lib/sicht.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const V = (c) => c.repeat(32);
const P = (id, mehr = {}) => ({ id, vorname: "Vera", nachname: `N-${id}`, ...mehr });
const ids = (l) => l.map((e) => e.id);
const mischen = (a, m, f, v) => T.eintraegeMischen(a === undefined ? a : kopie(a), kopie(m), kopie(f), v);

/* -------------------------------------------------------------------------- */
/* A  Konfliktmatrix                                                          */

describe("A Konfliktmatrix (WP48-KONFLIKT-ARCHITEKTUR.md 3)", () => {
  const a = [P("p1"), P("p2"), P("p3")];
  it("B-TW1: Leitung ändert Nachname von p2, Planung ihre eigene Dichte (p1) → beide, keine Frage", () => {
    const m = [P("p1", { dichte: "kompakt" }), P("p2"), P("p3")];
    const f = [P("p1"), P("p2", { nachname: "Neu" }), P("p3")];
    const r = mischen(a, m, f);
    expect(r.fragen).toEqual([]);
    expect(r.wert).toEqual([P("p1", { dichte: "kompakt" }), P("p2", { nachname: "Neu" }), P("p3")]);
  });
  it("dieselbe Person, verschiedene Eigenschaften → beide, keine Frage", () => {
    const r = mischen(a, [P("p1", { telefon: "1" }), P("p2"), P("p3")], [P("p1", { nachname: "X" }), P("p2"), P("p3")]);
    expect(r.fragen).toEqual([]);
    expect(r.wert[0]).toEqual(P("p1", { telefon: "1", nachname: "X" }));
  });
  it("dieselbe Person × Eigenschaft, gleicher Wert → keine Frage", () => {
    const r = mischen(a, [P("p1", { nachname: "X" }), P("p2"), P("p3")], [P("p1", { nachname: "X" }), P("p2"), P("p3")]);
    expect(r.fragen).toEqual([]);
  });
  it("dieselbe Person × Eigenschaft, verschieden → genau eine Frage, vorläufig meins; Rest zusammengeführt", () => {
    const m = [P("p1", { nachname: "Mein" }), P("p2", { telefon: "9" }), P("p3")];
    const f = [P("p1", { nachname: "Fremd" }), P("p2"), P("p3", { mobil: "7" })];
    const r = mischen(a, m, f);
    expect(r.fragen).toEqual([{ eintrag: "p1", prop: "nachname", meins: "Mein", fremd: "Fremd", meinsDa: true, fremdDa: true }]);
    expect(r.wert).toEqual([P("p1", { nachname: "Mein" }), P("p2", { telefon: "9" }), P("p3", { mobil: "7" })]);
  });
  it("Eigenschaft: ich entferne, fremd ändert → Frage mit meinsDa false; fremd entfernt, ich ändere → Frage mit fremdDa false", () => {
    const a2 = [P("p1", { telefon: "1" })];
    const r1 = mischen(a2, [{ id: "p1", vorname: "Vera", nachname: "N-p1" }], [P("p1", { telefon: "2" })]);
    expect(r1.fragen).toEqual([{ eintrag: "p1", prop: "telefon", meins: null, fremd: "2", meinsDa: false, fremdDa: true }]);
    expect(r1.wert[0]).not.toHaveProperty("telefon");
    const r2 = mischen(a2, [P("p1", { telefon: "3" })], [{ id: "p1", vorname: "Vera", nachname: "N-p1" }]);
    expect(r2.fragen).toEqual([{ eintrag: "p1", prop: "telefon", meins: "3", fremd: null, meinsDa: true, fremdDa: false }]);
  });
  it("nur fremd geändert/angelegt/entfernt → fremd; nur ich → meins", () => {
    expect(mischen(a, a, [P("p1"), P("p3"), P("p4")]).wert.map((e) => e.id)).toEqual(["p1", "p3", "p4"]);
    expect(mischen(a, [P("p1"), P("p3"), P("p5")], a).wert.map((e) => e.id)).toEqual(["p1", "p3", "p5"]);
  });
  it("Löschung gegen Änderung: fremd entfernt, ich geändert → Frage je Person, vorläufig behalten", () => {
    const r = mischen(a, [P("p1"), P("p2", { telefon: "1" }), P("p3")], [P("p1"), P("p3")]);
    expect(r.fragen).toEqual([{ eintrag: "p2", prop: null, meins: P("p2", { telefon: "1" }), fremd: null, meinsDa: true, fremdDa: false }]);
    expect(ids(r.wert)).toEqual(["p1", "p2", "p3"]);
  });
  it("Änderung gegen Löschung: ich entfernt, fremd geändert → Frage je Person, vorläufig entfernt", () => {
    const r = mischen(a, [P("p1"), P("p3")], [P("p1"), P("p2", { telefon: "1" }), P("p3")]);
    expect(r.fragen).toEqual([{ eintrag: "p2", prop: null, meins: null, fremd: P("p2", { telefon: "1" }), meinsDa: false, fremdDa: true }]);
    expect(ids(r.wert)).toEqual(["p1", "p3"]);
  });
  it("beide entfernt → entfernt, keine Frage", () => {
    const r = mischen(a, [P("p1"), P("p3")], [P("p1"), P("p3")]);
    expect(r).toEqual({ wert: [P("p1"), P("p3")], fragen: [] });
  });
  it("Anlage/Anlage: verschiedene Kennungen → beide; gleiche Kennung verschieden → Frage je Eintrag (nicht verschmelzen)", () => {
    const r = mischen(a, [...a, P("n1")], [...a, P("n2")]);
    expect(r.fragen).toEqual([]);
    expect(ids(r.wert)).toEqual(["p1", "p2", "p3", "n1", "n2"]);
    const r2 = mischen(a, [...a, P("n1", { nachname: "A", telefon: "1" })], [...a, P("n1", { nachname: "B", mobil: "2" })]);
    expect(r2.fragen).toEqual([{ eintrag: "n1", prop: null, meins: P("n1", { nachname: "A", telefon: "1" }), fremd: P("n1", { nachname: "B", mobil: "2" }), meinsDa: true, fremdDa: true }]);
    expect(r2.wert[3]).toEqual(P("n1", { nachname: "A", telefon: "1" }));
  });
  it("Review HOCH-1: Rücknahme nach unklarer Sendung wird Frage (Eigenschaft, Löschen+Rückgängig, Anlegen+Entfernen); Unberührtes bleibt frei", () => {
    /* gesendet (unklar): p1.nachname „b", p2 entfernt, n1 angelegt. Server hat die Sendung erhalten; dazu fremd p3.mobil. */
    const gesendet = [P("p1", { nachname: "b" }), P("p3"), P("n1")];
    const f = [P("p1", { nachname: "b" }), P("p3", { mobil: "7" }), P("n1")];
    /* lokal alles zurückgenommen, dafür p3.telefon geändert */
    const m = [P("p1"), P("p2"), P("p3", { telefon: "1" })];
    const r = mischen(a, m, f, { gesendet });
    expect(r.fragen.map((q) => [q.eintrag, q.prop]).sort()).toEqual([["n1", null], ["p1", "nachname"], ["p2", null]]);
    expect(r.wert.find((e) => e.id === "p3")).toEqual(P("p3", { telefon: "1", mobil: "7" }));
    /* gesendeter Wert nicht deutbar → alles vorsichtig */
    expect(mischen(a, a, [P("p1"), P("p2"), P("p3", { mobil: "7" })], { gesendet: null }).fragen).toHaveLength(1);
  });
  it("Reihenfolge: die des Servers; eigene neue Einträge hinter ihrem Vorgänger", () => {
    const r = mischen(a, [P("x0"), P("p1"), P("n1"), P("p2"), P("p3")], [P("p3b"), P("p1"), P("p2"), P("p3")]);
    expect(ids(r.wert)).toEqual(["x0", "p3b", "p1", "n1", "p2", "p3"]);
  });
  it("eigene Umsortierung gemeinsamer Einträge, doppelte/fehlende Kennung, keine Liste → unmischbar", () => {
    expect(mischen(a, [P("p2"), P("p1"), P("p3")], a)).toEqual({ unmischbar: "reihenfolge" });
    expect(mischen(a, [P("p1"), P("p1")], a)).toEqual({ unmischbar: "form" });
    expect(mischen(a, [{ vorname: "x" }], a)).toEqual({ unmischbar: "form" });
    expect(mischen(a, a, { p1: 1 })).toEqual({ unmischbar: "form" });
    expect(mischen(a, [{ id: 1 }, { id: "1" }], a)).toEqual({ unmischbar: "form" });
    /* fremde Umsortierung ist kein Problem: dann gilt die des Servers */
    expect(ids(mischen(a, a, [P("p3"), P("p1"), P("p2")]).wert)).toEqual(["p3", "p1", "p2"]);
  });
  it("vorsichtig (Sendung unklar): „nur ich geändert“ wird Frage, sobald fremd ≠ meins; gleich → keine", () => {
    const m = [P("p1", { nachname: "Mein" }), P("p2"), P("p3")];
    expect(mischen(a, m, a, true).fragen).toEqual([{ eintrag: "p1", prop: "nachname", meins: "Mein", fremd: "N-p1", meinsDa: true, fremdDa: true }]);
    expect(mischen(a, m, m, true).fragen).toEqual([]);
    /* nur auf die genannten Einträge/Eigenschaften beschränkt */
    const s = new Set(["p2\u0000telefon"]);
    expect(mischen(a, m, a, s).fragen).toEqual([]);
    expect(mischen(a, [P("p1"), P("p2", { telefon: "1" }), P("p3")], a, s).fragen.map((q) => q.prop)).toEqual(["telefon"]);
    /* Eintragsebene: vorsichtig auch für eigenes Entfernen und Anlegen */
    expect(mischen(a, [P("p1"), P("p3")], a, true).fragen.map((q) => [q.eintrag, q.prop])).toEqual([["p2", null]]);
    expect(mischen(a, [...a, P("n1")], a, true).fragen.map((q) => [q.eintrag, q.prop])).toEqual([["n1", null]]);
  });
  it("Mehrfachänderungen: je Widerspruch eine Frage, alles andere bleibt", () => {
    const m = [P("p1", { nachname: "a", telefon: "a" }), P("p2", { nachname: "a" }), P("p3", { mobil: "a" })];
    const f = [P("p1", { nachname: "b", telefon: "b" }), P("p2", { nachname: "b" }), P("p3", { anschrift: "b" })];
    const r = mischen(a, m, f);
    expect(r.fragen.map((q) => `${q.eintrag}.${q.prop}`).sort()).toEqual(["p1.nachname", "p1.telefon", "p2.nachname"]);
    expect(r.wert[2]).toEqual(P("p3", { mobil: "a", anschrift: "b" }));
  });
  it("Basis fehlt (Feld war leer) → wie leere Liste", () => {
    expect(mischen(undefined, [P("a")], [P("b")]).wert.map((e) => e.id)).toEqual(["a", "b"]);
  });
});

/* -------------------------------------------------------------------------- */
/* B  Verdrahtung                                                             */

const betrieb = (personen) => ({ id: "m1", name: "Haus", personen, dienstarten: [{ id: "F", name: "Früh" }], abweichungen: {}, erfassung: {} });
const GET = (m, versionen = { "kern:personen": V("a"), "kern:dienstarten": V("d") }) => ({ bestand: { mandanten: [m] }, etag: 3,
  teile: { format: 1, epoche: "e0e0e0e0", versionen } });
const start = (personen) => T.teilwegStart(GET(betrieb(personen)), "m1");
const senden = (z, lokal, antwort) => {
  const d = T.deltaBilden(z, lokal);
  const r = T.rumpfBauen(z, d.delta, { neueKennung: () => "kennung-0001", sitzung: "s1" });
  return { rumpf: r.rumpf, e: T.antwortVerarbeiten(r.zustand, antwort) };
};
const k409 = (aktuell, version = V("b")) => ({ status: 409, daten: { code: "TEILE_KONFLIKT",
  konflikt: { kern: [{ feld: "personen", aktuell, version }], zellen: [] }, versionen: { "kern:personen": version } } });

describe("B Verdrahtung", () => {
  const basis = [P("p1"), P("l1")];
  it("409 auf personen → „mischen“ (keine Kernfeldfrage); mischungAnwenden auf den JÜNGSTEN Stand; Delta mit neuer Version", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] };
    const { e } = senden(z, lokal, k409([P("p1"), P("l1", { nachname: "Leitung" })]));
    expect(e.ergebnis).toBe("mischen");
    expect(e.zustand.konflikte).toEqual([]);
    expect(T.deltaBilden(e.zustand, lokal)).toEqual({ gesperrt: "mischen-offen" });
    expect(T.rumpfBauen(e.zustand, { kern: {}, zellen: [] }, { neueKennung: () => "x", sitzung: "s1" }).grund).toBe("mischen-offen");
    /* Eingabe während des Sendens: auch die bleibt. */
    const juengster = { ...lokal, personen: [P("p1", { dichte: "kompakt", thema: "dunkel" }), P("l1")] };
    const mm = T.mischungAnwenden(e.zustand, juengster);
    expect(mm.zustand).toMatchObject({ phase: "bereit", konflikte: [], mischen: [] });
    expect(mm.lokal.personen).toEqual([P("p1", { dichte: "kompakt", thema: "dunkel" }), P("l1", { nachname: "Leitung" })]);
    const d = T.deltaBilden(mm.zustand, mm.lokal).delta;
    expect(d.kern.personen.basis).toBe(V("b"));
    expect(d.kern.personen.wert).toEqual(mm.lokal.personen);
  });
  it("echter Widerspruch → Eintragsfrage; „fremd“ setzt nur diese Eigenschaft, „meins“ lässt sie; Unabhängiges bleibt in beiden", () => {
    for (const wahl of ["fremd", "meins"]) {
      const z = start(basis);
      const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1", { nachname: "Mein" })] };
      const { e } = senden(z, lokal, k409([P("p1"), P("l1", { nachname: "Fremd", telefon: "5" })]));
      const mm = T.mischungAnwenden(e.zustand, lokal);
      expect(mm.zustand.phase).toBe("konflikt");
      expect(mm.zustand.konflikte).toEqual([{ id: "e:personen:l1:nachname", art: "eintrag", feld: "personen", eintrag: "l1",
        prop: "nachname", meins: "Mein", fremd: "Fremd", meinsDa: true, fremdDa: true }]);
      expect(T.deltaBilden(mm.zustand, mm.lokal)).toEqual({ gesperrt: "frage-offen" });
      const r = T.aufloesen(T.waehlen(mm.zustand, "e:personen:l1:nachname", wahl), mm.lokal);
      expect(r.lokal.personen).toEqual([P("p1", { dichte: "kompakt" }), P("l1", { nachname: wahl === "fremd" ? "Fremd" : "Mein", telefon: "5" })]);
      expect(T.deltaBilden(r.zustand, r.lokal).delta.kern.personen.basis).toBe(V("b"));
    }
  });
  it("Löschung gegen Änderung: „fremd“ entfernt / setzt wieder ein (an der Stelle des Servers), „meins“ lässt", () => {
    const b3 = [P("p1"), P("x1"), P("l1")];
    /* fremd entfernt x1, ich habe x1 geändert */
    let z = start(b3);
    let lokal = { ...z.basis, personen: [P("p1"), P("x1", { telefon: "1" }), P("l1")] };
    let mm = T.mischungAnwenden(senden(z, lokal, k409([P("p1"), P("l1")])).e.zustand, lokal);
    expect(mm.zustand.konflikte.map((f) => f.id)).toEqual(["e:personen:x1:*"]);
    expect(ids(T.aufloesen(T.waehlen(mm.zustand, "e:personen:x1:*", "fremd"), mm.lokal).lokal.personen)).toEqual(["p1", "l1"]);
    expect(ids(T.aufloesen(T.waehlen(mm.zustand, "e:personen:x1:*", "meins"), mm.lokal).lokal.personen)).toEqual(["p1", "x1", "l1"]);
    /* ich habe x1 entfernt, fremd hat x1 geändert */
    z = start(b3);
    lokal = { ...z.basis, personen: [P("p1"), P("l1")] };
    mm = T.mischungAnwenden(senden(z, lokal, k409([P("p1"), P("x1", { telefon: "2" }), P("l1")])).e.zustand, lokal);
    expect(mm.zustand.konflikte.map((f) => [f.id, f.meinsDa, f.fremdDa])).toEqual([["e:personen:x1:*", false, true]]);
    expect(T.aufloesen(T.waehlen(mm.zustand, "e:personen:x1:*", "fremd"), mm.lokal).lokal.personen).toEqual([P("p1"), P("x1", { telefon: "2" }), P("l1")]);
    expect(ids(T.aufloesen(T.waehlen(mm.zustand, "e:personen:x1:*", "meins"), mm.lokal).lokal.personen)).toEqual(["p1", "l1"]);
  });
  it("unzusammenführbar (eigene Umsortierung) → wie bisher eine Frage je Kernfeld", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("l1"), P("p1")] };
    const { e } = senden(z, lokal, k409([P("p1"), P("l1", { nachname: "X" })]));
    expect(e.ergebnis).toBe("konflikt");
    expect(e.zustand.konflikte.map((f) => f.id)).toEqual(["k:personen"]);
  });
  it("andere Kernfelder (dienstarten) bleiben bei der Frage je Kernfeld (E-K1 offen)", () => {
    const z = start(basis);
    const lokal = { ...z.basis, dienstarten: [{ id: "F", name: "Früh" }, { id: "S", name: "Spät" }] };
    const d = T.deltaBilden(z, lokal).delta;
    const r = T.rumpfBauen(z, d, { neueKennung: () => "kennung-0002", sitzung: "s1" });
    const e = T.antwortVerarbeiten(r.zustand, { status: 409, daten: { code: "TEILE_KONFLIKT", konflikt: { zellen: [],
      kern: [{ feld: "dienstarten", aktuell: [{ id: "F", name: "Früh" }, { id: "N", name: "Nacht" }], version: V("e") }] } } });
    expect(e.zustand.konflikte.map((f) => f.id)).toEqual(["k:dienstarten"]);
  });
  it("409 ohne Version für das Feld → nicht mischen (Wert und Version gehören zusammen), Frage je Kernfeld", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] };
    const { e } = senden(z, lokal, { status: 409, daten: { code: "TEILE_KONFLIKT", konflikt: { zellen: [],
      kern: [{ feld: "personen", aktuell: [P("p1"), P("l1", { nachname: "X" })] }] } } });
    expect(e.zustand.konflikte.map((f) => f.id)).toEqual(["k:personen"]);
  });
  it("unklare Sendung → vorsichtiges Mischen: ein zurückgesetzter Wert wird Frage, nicht still wieder geschrieben (ABA)", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] };
    const d = T.deltaBilden(z, lokal).delta;
    let r = T.rumpfBauen(z, d, { neueKennung: () => "kennung-0003", sitzung: "s1" });
    const lose = T.antwortVerarbeiten(r.zustand, { status: null, netz: true });
    expect(lose.zustand.unklar).toEqual(["k:personen"]);
    /* Wiederholung derselben Sendung → 409: Server hat inzwischen p1.dichte zurückgesetzt und l1 geändert. */
    r = T.rumpfBauen(lose.zustand, d, { neueKennung: () => "kennung-0004", sitzung: "s1" });
    expect(r.rumpf.anfrage).toBe("kennung-0003");
    const e = T.antwortVerarbeiten(r.zustand, k409([P("p1"), P("l1", { nachname: "X" })]));
    expect(e.zustand.mischen[0].vorsichtig).toEqual({ gesendet: lokal.personen });
    const mm = T.mischungAnwenden(e.zustand, lokal);
    expect(mm.zustand.konflikte.map((f) => f.id)).toEqual(["e:personen:p1:dichte"]);
    expect(mm.zustand.unklar).toEqual([]);
    expect(mm.lokal.personen[1]).toEqual(P("l1", { nachname: "X" }));
  });
  it("neuAufsetzen mit offener Eintragsfrage: bleibt Frage (nie still „meins“), Unabhängiges wird gemischt", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1", { nachname: "Mein" })] };
    const mm = T.mischungAnwenden(senden(z, lokal, k409([P("p1"), P("l1", { nachname: "Fremd" })])).e.zustand, lokal);
    expect(mm.zustand.konflikte).toHaveLength(1);
    /* Frisches GET mit derselben Version (nichts Neues) und mit einer weiteren fremden Änderung. */
    for (const [frisch, version] of [[[P("p1"), P("l1", { nachname: "Fremd" })], V("b")], [[P("p1", { mobil: "7" }), P("l1", { nachname: "Fremd" })], V("c")]]) {
      const n = T.neuAufsetzen(mm.zustand, GET(betrieb(frisch), { "kern:personen": version, "kern:dienstarten": V("d") }), mm.lokal);
      expect(n.ergebnis).toBe("konflikt");
      expect(n.zustand.konflikte.map((f) => f.id)).toEqual(["e:personen:l1:nachname"]);
      expect(n.lokal.personen[0]).toEqual(P("p1", { dichte: "kompakt", ...(version === V("c") ? { mobil: "7" } : {}) }));
    }
  });
  it("neuAufsetzen ohne Frage: fremde Personenänderung und eigene Dichte → aufgesetzt, beide im lokalen Stand", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] };
    const n = T.neuAufsetzen(z, GET(betrieb([P("p1"), P("l1", { nachname: "L" })]), { "kern:personen": V("c"), "kern:dienstarten": V("d") }), lokal);
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.personen).toEqual([P("p1", { dichte: "kompakt" }), P("l1", { nachname: "L" })]);
    expect(T.deltaBilden(n.zustand, n.lokal).delta.kern.personen.basis).toBe(V("c"));
  });
  it("teilSpeichern: 409 → gemischt auf den jüngsten Stand (Eingabe während des Sendens bleibt) → zweiter POST mit neuer Version", async () => {
    const z = start(basis);
    let bestand = { session: { mandantId: "m1" }, mandanten: [{ ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] }] };
    const posts = [];
    const fremd = [P("p1"), P("l1", { nachname: "Leitung" })];
    const r = await W.teilSpeichern(z, { bestand, neuester: () => bestand, durch: "x", sitzung: "s1", neueKennung: () => `k-${posts.length}-0000`,
      senden: async (rumpf) => {
        posts.push(kopie(rumpf));
        if (posts.length === 1) {
          /* Während der Sendung gibt die Person weiter ein. */
          bestand = { ...bestand, mandanten: [{ ...bestand.mandanten[0], personen: [P("p1", { dichte: "kompakt", thema: "hell" }), P("l1")] }] };
          return k409(fremd);
        }
        return { status: 200, daten: { ok: true, versionen: { "kern:personen": V("c") } } };
      },
      holen: async () => { throw new Error("kein GET nötig"); },
      uebernehmen: (b, e) => { expect(e).toBeUndefined(); bestand = b; } });
    expect(r.ergebnis).toBe("gespeichert");
    expect(posts).toHaveLength(2);
    expect(posts[1].kern.personen).toEqual({ basis: V("b"), wert: [P("p1", { dichte: "kompakt", thema: "hell" }), P("l1", { nachname: "Leitung" })] });
    expect(bestand.mandanten[0].personen[1].nachname).toBe("Leitung");
  });
  it("teilSpeichern: Dauerwettlauf → nach höchstens 5 Runden „fehler“, nichts verloren, lokaler Stand enthält Fremdes und Eigenes", async () => {
    const z = start(basis);
    let bestand = { session: { mandantId: "m1" }, mandanten: [{ ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1")] }] };
    let n = 0;
    const r = await W.teilSpeichern(z, { bestand, neuester: () => bestand, durch: "x", sitzung: "s1", neueKennung: () => `k-${n}-00000`,
      senden: async () => { n += 1; return k409([P("p1"), P("l1", { nachname: `L${n}` })], V(String(n % 10))); },
      holen: async () => { throw new Error("kein GET"); }, uebernehmen: (b) => { bestand = b; } });
    expect(n).toBe(5);
    expect(r.ergebnis).toBe("fehler");
    expect(bestand.mandanten[0].personen).toEqual([P("p1", { dichte: "kompakt" }), P("l1", { nachname: "L5" })]);
  });
  it("vollVorbereiten mischt personen ebenso (Rückfall auf den Voll-PUT)", () => {
    const z = start(basis);
    const lokal = { ...z.basis, personen: [P("p1", { dichte: "kompakt" }), P("l1", { nachname: "Mein" })], zyklus: ["F"] };
    const v = W.vollVorbereiten(z, lokal, GET(betrieb([P("p1", { mobil: "1" }), P("l1", { nachname: "Fremd" })])));
    expect(v.ergebnis).toBe("konflikt");
    expect(v.zustand.konflikte.map((f) => f.id)).toEqual(["e:personen:l1:nachname"]);
    expect(v.lokal.personen).toEqual([P("p1", { dichte: "kompakt", mobil: "1" }), P("l1", { nachname: "Mein" })]);
    const r = W.teilEntscheiden(v.zustand, { "e:personen:l1:nachname": "fremd" }, { session: { mandantId: "m1" }, mandanten: [v.lokal] });
    expect(r.bestand.mandanten[0].personen[1].nachname).toBe("Fremd");
  });
  it("Texte: Stammdaten vs. Anzeigeeinstellung, Löschung/Änderung; Sicherung nennt Eintrag und Eigenschaft", () => {
    const m = betrieb([P("p1", { vorname: "Pia", nachname: "Plan" }), P("l1", { vorname: "Lea", nachname: "Lange" })]);
    const t1 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "l1", prop: "nachname", meins: "Mein", fremd: "Fremd", meinsDa: true, fremdDa: true }, m, bezeichne);
    expect(t1).toEqual({ titel: "Stammdaten von Lea Lange: Nachname", meins: "Mein", fremd: "Fremd", hinweis: "" });
    const t2 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "p1", prop: "thema", meins: "hell", fremd: "dunkel", meinsDa: true, fremdDa: true }, m, bezeichne);
    expect(t2).toEqual({ titel: "Anzeigeeinstellung von Pia Plan: Farbstimmung", meins: "Hell", fremd: "Dunkel",
      hinweis: "Betrifft nur die Darstellung, keine Personaldaten." });
    const tW = T.frageText({ art: "eintrag", feld: "personen", eintrag: "p1", prop: "weckzeit", meins: { aktiv: true }, fremd: { aktiv: false }, meinsDa: true, fremdDa: true }, m, bezeichne);
    expect([tW.titel, tW.hinweis]).toEqual(["Benachrichtigungseinstellung von Pia Plan: Weckruf zur Schicht", "Betrifft nur Erinnerungen an diese Person, keine Personaldaten."]);
    const t3 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "x1", prop: null, meins: null, fremd: P("x1", { vorname: "Xa", nachname: "Ver" }), meinsDa: false, fremdDa: true }, m, bezeichne);
    expect(t3.titel).toBe("Person Xa Ver entfernt oder geändert");
    expect([t3.meins, t3.fremd]).toEqual(["entfernt", "behalten, wie gespeichert"]);
    expect(t3.hinweis, "eigene Löschung: kein Hinweis aufs Anlegen").not.toMatch(/anzulegen/);
    /* NIEDRIG-8: fremd entfernt, bei mir vorhanden → „Meins setzen“ legt neu an; die Folge ohne Anlegerecht steht vorab da. */
    const t6 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "x1", prop: null, meins: P("x1", { vorname: "Xa", nachname: "Ver" }), fremd: null, meinsDa: true, fremdDa: false }, m, bezeichne);
    expect([t6.titel, t6.meins, t6.fremd]).toEqual(["Person Xa Ver entfernt oder geändert", "behalten, wie bei dir", "entfernt"]);
    expect(t6.hinweis).toBe("Im gespeicherten Stand fehlt dieser Eintrag; bei dir ist er vorhanden. „Meins setzen“ legt die Person (wieder) an."
      + " Das geht nur mit dem Recht, Personal anzulegen — sonst wird das Speichern abgelehnt; dann „Fremdes übernehmen“ wählen.");
    const t7 = T.frageText({ art: "eintrag", feld: "wuensche", eintrag: "w1", prop: null, meins: { id: "w1", name: "W" }, fremd: null, meinsDa: true, fremdDa: false }, m, bezeichne);
    expect(t7.hinweis, "nur Personal").toBe("Im gespeicherten Stand fehlt dieser Eintrag; bei dir ist er vorhanden.");
    const t5 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "p1", prop: "qualifikationen", meins: ["q1", "q2"], fremd: [], meinsDa: true, fremdDa: true }, m, bezeichne);
    expect([t5.titel, t5.meins, t5.fremd]).toEqual(["Stammdaten von Pia Plan: Qualifikationen", "q1, q2", "leer"]);
    const t4 = T.frageText({ art: "eintrag", feld: "personen", eintrag: "p1", prop: "kontrastmodus", meins: true, fremd: false, meinsDa: true, fremdDa: false }, m, bezeichne);
    expect([t4.meins, t4.fremd]).toEqual(["an", "leer"]);
    const s = W.sicherungInhalt({ ...start([P("p1")]), konflikte: [{ id: "e:personen:p1:thema", art: "eintrag", feld: "personen", eintrag: "p1", prop: "thema", meins: "hell", fremd: "dunkel" }] },
      { mandanten: [m] }, "2026-11-30T00:00:00Z");
    expect(s.offeneFragen).toEqual([{ art: "eintrag", feld: "personen", k: null, meins: "hell", fremd: "dunkel", eintrag: "p1", eigenschaft: "thema" }]);
  });
});

/* -------------------------------------------------------------------------- */
/* C  Gleichlauf                                                              */

describe("C Gleichlauf der persönlichen Anzeige- und Benachrichtigungseinstellungen", () => {
  const ALLE = [...T.PERSOENLICHE_EINSTELLUNGEN, ...T.PERSOENLICHE_BENACHRICHTIGUNG];
  it("Oberfläche und Server meinen dieselben persönlichen Einstellungen (sicht.mjs EIGENE_EINSTELLUNGEN), Anzeige und Benachrichtigung getrennt", () => {
    expect([...ALLE].sort()).toEqual([...EIGENE_EINSTELLUNGEN].sort());
    expect(T.PERSOENLICHE_EINSTELLUNGEN.filter((k) => T.PERSOENLICHE_BENACHRICHTIGUNG.includes(k))).toEqual([]);
    expect(EIGENE_EINSTELLUNGEN.filter((k) => !VOLL_PERSON_WEG.includes(k))).toEqual([]);
  });
  it("jede ist ein Personenfeld der eigenen Person (sicht.mjs PERSONENFELDER) und in der eigenen Sicht", () => {
    const p = { id: "x", vorname: "A", nachname: "B", ...Object.fromEntries(ALLE.map((k) => [k, "w"])) };
    for (const k of ALLE) {
      expect(PERSONENFELDER, k).toContain(k);
      expect(vollPersonSicht(p, "x"), k).toHaveProperty(k);
    }
    /* Betreiberentscheidung 2026-12-01 (ARCHITEKTUR 12.2, Option B): Planung und Leitung bekommen sie an fremden Personen
       nicht mehr (vorher festgehalten: alle). Eine Frage zu fremden persönlichen Einstellungen kann deshalb nicht entstehen. */
    const fremd = vollPersonSicht(p, "y");
    expect(ALLE.filter((k) => Object.prototype.hasOwnProperty.call(fremd, k))).toEqual([]);
  });
  it("SELBST_FELDER (die Person setzt sie selbst): alle — auch startansicht/wenigerBewegung (12.1) und weckzeit/benachrichtigung (2026-12-01)", () => {
    const q = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    const block = /const SELBST_FELDER = \[([\s\S]*?)\];/.exec(q);
    expect(block).toBeTruthy();
    const selbst = [...block[1].replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(ALLE.filter((k) => !selbst.includes(k))).toEqual([]);
  });
  it("MISCHBAR ist ausdrücklich nur personen (E-K1 offen)", () => {
    expect(T.MISCHBAR).toEqual(["personen"]);
  });
});

/* -------------------------------------------------------------------------- */
/* M  Modell                                                                  */

function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const PROPS = ["nachname", "thema", "telefon"];
const WERTE = ["a", "b", "c"];
/** Startwerte aus WERTE (Review MITTEL-2): so sind Rücknahmen auf den Basiswert häufig. */
const Q = (id) => ({ id, vorname: "a", nachname: "a" });

/** Simulierter Teilweg-Server für das Kernfeld personen (Version = stabiles JSON, alles oder nichts, Kennungsvermerk). */
function server(rng, verletzung) {
  /* absichten: harte Absicht (Eingabe/„meins"): genau dieser Wert soll auf den Server.
     ruecknahmen: Rückgängig auf den Basiswert = „meine ausstehende Änderung zurücknehmen" — erfüllt, solange auf dem Server
     nicht MEIN eigener (z. B. unklar gesendeter) Wert steht; ein fremder Wert ist in Ordnung (Review HOCH-1).
     autor: wer welche Einheit zuletzt geschrieben hat. */
  const s = { personen: [Q("p1"), Q("p2"), Q("p3")], merk: new Map(), absichten: {}, ruecknahmen: {}, autor: new Map(), stand: 1, verluste: 0 };
  s.version = () => `v${T.stabil(s.personen)}`.slice(0, 2000);
  s.lesen = () => ({ status: 200, daten: { bestand: { mandanten: [{ id: "m1", personen: kopie(s.personen) }] }, etag: s.stand,
    teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:personen": s.version() } } } });
  /** I1: jede vom Client geänderte Einheit muss seine Absicht mit genau diesem Wert sein. */
  const pruefe = (wer, schl, wert) => {
    s.autor.set(schl, wer);
    const a = s.absichten[wer];
    if (!a) return;   // Fremdschreiber
    const r = s.ruecknahmen[wer];
    if (r.has(schl) && T.gleich(r.get(schl), wert)) { r.delete(schl); return; }
    if (!a.has(schl) || !T.gleich(a.get(schl), wert)) verletzung(`I1 ${wer} schrieb ${schl}=${JSON.stringify(wert)} ohne Absicht (${a.has(schl) ? JSON.stringify(a.get(schl)) : "keine"})`);
    a.delete(schl);
  };
  /** Wert einer Einheit auf dem Server (Symbol, wenn der Eintrag fehlt). */
  s.wert = (schl) => {
    const [id, p] = schl.split("|");
    const e = s.personen.find((x) => x.id === id);
    return p === "*" ? !!e : e ? (e[p] === undefined ? null : e[p]) : Symbol("fehlt");
  };
  /** I2 für Rücknahmen: verletzt nur, wenn noch MEIN Wert (≠ Rücknahme) auf dem Server steht. */
  s.ruecknahmenPruefen = (wer, verletzung) => {
    for (const [k, w] of s.ruecknahmen[wer]) {
      const ist = s.wert(k);
      if (s.autor.get(k) === wer && typeof ist !== "symbol" && !T.gleich(ist, w))
        verletzung(`I2 ${wer}: Rücknahme ${k}=${JSON.stringify(w)} verloren, eigener Wert ${JSON.stringify(ist)} steht noch`);
    }
    s.ruecknahmen[wer].clear();
  };
  s.schreiben = (neu, wer) => {
    const A = new Map(s.personen.map((e) => [e.id, e])), N = new Map(neu.map((e) => [e.id, e]));
    for (const id of new Set([...A.keys(), ...N.keys()])) {
      const a = A.get(id), n = N.get(id);
      if (!a && n) { pruefe(wer, `${id}|*`, true); for (const p of Object.keys(n)) if (p !== "id") pruefe(wer, `${id}|${p}`, n[p]); }
      else if (a && !n) pruefe(wer, `${id}|*`, false);
      else if (a && n) for (const p of new Set([...Object.keys(a), ...Object.keys(n)])) if (!T.gleich(a[p], n[p])) pruefe(wer, `${id}|${p}`, n[p] === undefined ? null : n[p]);
    }
    s.personen = kopie(neu);
    s.stand += 1;
  };
  s.fremdschreiben = () => {
    const l = kopie(s.personen);
    const x = rng();
    if (x < 0.15 && l.length > 1) l.splice(Math.floor(rng() * l.length), 1);
    else if (x < 0.3) l.push(Q(`f${s.stand}`));
    else if (x < 0.4 && l.length) delete l[Math.floor(rng() * l.length)][PROPS[Math.floor(rng() * PROPS.length)]];
    else if (l.length) { const e = l[Math.floor(rng() * l.length)]; e[PROPS[Math.floor(rng() * PROPS.length)]] = WERTE[Math.floor(rng() * WERTE.length)]; }
    s.schreiben(l, "F");
  };
  s.post = (rumpf, stoerung) => {
    const abdruck = T.stabil({ ...rumpf, anfrage: undefined });
    if (rumpf.anfrage && s.merk.has(rumpf.anfrage)) {
      const v = s.merk.get(rumpf.anfrage);
      return v.abdruck === abdruck ? v.antwort : { status: 422, daten: { code: "ANFRAGE_WIEDERVERWENDET" } };
    }
    const t = rumpf.kern && rumpf.kern.personen;
    if (!t) return { status: 422, daten: { code: "TEILE_UNGUELTIG" } };
    if (t.basis !== s.version() && !T.gleich(t.wert, s.personen)) {
      s.gesehen(rumpf.durch);
      return { status: 409, daten: { code: "TEILE_KONFLIKT", epoche: "e0e0e0e0", versionen: { "kern:personen": s.version() },
        konflikt: { kern: [{ feld: "personen", aktuell: kopie(s.personen), version: s.version() }], zellen: [] } } };
    }
    s.schreiben(t.wert, rumpf.durch);
    const antwort = { status: 200, daten: { ok: true, etag: s.stand, epoche: "e0e0e0e0", versionen: { "kern:personen": s.version() } } };
    if (rumpf.anfrage) s.merk.set(rumpf.anfrage, { abdruck, antwort });
    if (stoerung === "nachher") { s.verluste += 1; return { status: null, netz: true }; }
    return antwort;
  };
  /** Die Oberfläche `wer` erfährt den aktuellen Stand (409-Antwort, frisches GET): Absichten, die er schon erfüllt, sind
      verbraucht — sie wird sie nicht mehr senden, ein späteres fremdes Überschreiben ist kein Verlust für sie. */
  s.gesehen = (wer) => {
    const ab = s.absichten[wer];
    if (ab) for (const [k, w] of [...ab]) if (T.gleich(s.wert(k), w)) ab.delete(k);
  };
  return s;
}

/** Eine Oberfläche: Zustand, lokaler Stand, Absichten (Schlüssel `id|prop` bzw. `id|*`). */
function oberflaeche(name, srv) {
  const g = srv.lesen().daten;
  srv.absichten[name] = new Map();
  srv.ruecknahmen[name] = new Map();
  return { name, teil: T.teilwegStart(g, "m1"), bestand: { session: { mandantId: "m1" }, mandanten: [g.bestand.mandanten[0]] }, nr: 0 };
}
const personenVon = (o) => o.bestand.mandanten[0].personen;
const setzePersonen = (o, l) => { o.bestand = { ...o.bestand, mandanten: [{ ...o.bestand.mandanten[0], personen: l }] }; };

function eingeben(o, srv, rng) {
  const l = kopie(personenVon(o));
  const ab = srv.absichten[o.name];
  const rn = srv.ruecknahmen[o.name];
  /** Eingabe einer Eigenschaft: gleich dem lokalen Wert → keine Änderung; gleich dem Basiswert → Rücknahme (nicht von
      „nichts geändert“ zu unterscheiden, also keine harte Absicht); sonst harte Absicht. */
  const setze = (e, p, w) => {
    const k = `${e.id}|${p}`;
    const jetzt = e[p] === undefined ? null : e[p];
    if (w === null) delete e[p]; else e[p] = w;
    if (T.gleich(jetzt, w)) return;
    const b = (o.teil.basis.personen || []).find((y) => y.id === e.id);
    if (b && T.gleich(b[p] === undefined ? null : b[p], w)) { ab.delete(k); rn.set(k, w); return; }
    rn.delete(k);
    ab.set(k, w);
  };
  const x = rng();
  if (x < 0.1 && l.length > 1) {
    const i = Math.floor(rng() * l.length);
    const id = l[i].id;
    l.splice(i, 1);
    for (const k of [...ab.keys(), ...rn.keys()]) if (k.startsWith(`${id}|`)) { ab.delete(k); rn.delete(k); }
    ab.set(`${id}|*`, false);
  } else if (x < 0.2) {
    const id = `${o.name}${++o.nr}`;
    const e = Q(id);
    l.splice(Math.floor(rng() * (l.length + 1)), 0, e);
    ab.set(`${id}|*`, true);
    for (const p of Object.keys(e)) if (p !== "id") ab.set(`${id}|${p}`, e[p]);
  } else if (x < 0.35 && l.length) {
    /* Rückgängig: eine Eigenschaft zurück auf den Wert der Basis (auch nach unklarer Sendung, Review HOCH-1). */
    const e = l[Math.floor(rng() * l.length)];
    const p = PROPS[Math.floor(rng() * PROPS.length)];
    const b = (o.teil.basis.personen || []).find((y) => y.id === e.id);
    setze(e, p, b && Object.prototype.hasOwnProperty.call(b, p) ? b[p] : null);
  } else if (x < 0.42 && l.length) {
    const e = l[Math.floor(rng() * l.length)];
    setze(e, PROPS[Math.floor(rng() * PROPS.length)], null);
  } else if (l.length) {
    const e = l[Math.floor(rng() * l.length)];
    setze(e, PROPS[Math.floor(rng() * PROPS.length)], WERTE[Math.floor(rng() * WERTE.length)]);
  }
  setzePersonen(o, l);
}

/** Ein Speichervorgang über den echten Ablauf (teilSpeichern), Entscheidungen zufällig je Frage. */
/** Alle offenen Fragen entscheiden (zufällig je Frage). „meins" = der JETZIGE lokale Wert ist ausdrücklich gewollt. */
function entscheiden(o, srv, rng, verletzung) {
  const ab = srv.absichten[o.name];
  const wahl = {};
  const lokalE = (id) => personenVon(o).find((e) => e.id === id);
  for (const f of o.teil.konflikte) {
    const w = rng() < 0.5 ? "fremd" : "meins";
    wahl[f.id] = w;
    if (f.art !== "eintrag") { verletzung(`I3 ${o.name}: Frage je Kernfeld ${f.id}`); continue; }
    const e = lokalE(f.eintrag);
    const rn = srv.ruecknahmen[o.name];
    for (const k of [...rn.keys()]) if (f.prop === null ? k.startsWith(`${f.eintrag}|`) : k === `${f.eintrag}|${f.prop}`) rn.delete(k);
    if (w === "fremd") {
      if (f.prop === null) { for (const k of [...ab.keys()]) if (k.startsWith(`${f.eintrag}|`)) ab.delete(k); }
      else ab.delete(`${f.eintrag}|${f.prop}`);
    } else if (f.prop === null) {
      /* „meins" bei inzwischen gleichem Stand (lokal = gespeicherte Fassung) ist keine Schreibabsicht. */
      if (T.gleich(e === undefined ? null : e, f.fremd)) continue;
      ab.set(`${f.eintrag}|*`, !!e);
      if (e) for (const p of Object.keys(e)) if (p !== "id") ab.set(`${f.eintrag}|${p}`, e[p]);
      /* „deine Fassung" des ganzen Eintrags: Eigenschaften nur der anderen Fassung entfallen ausdrücklich. */
      if (e && f.fremd && typeof f.fremd === "object") for (const p of Object.keys(f.fremd)) if (p !== "id" && !(p in e)) ab.set(`${f.eintrag}|${p}`, null);
    } else if (e) {
      const w = e[f.prop] === undefined ? null : e[f.prop];
      if (!T.gleich(w, f.fremd)) ab.set(`${f.eintrag}|${f.prop}`, w);
    }
  }
  const r = W.teilEntscheiden(o.teil, wahl, o.bestand);
  if (!r) verletzung(`I3 ${o.name}: Entscheidung nicht anwendbar`);
  else { o.teil = r.teil; o.bestand = r.bestand; }
}

/** Eine Absicht ist verbraucht, sobald die EIGENE Basis sie als gespeichert führt und lokal nichts anderes steht (dann
    sendet die Oberfläche sie nicht mehr; ein späteres Überschreiben durch andere ist kein Verlust dieser Oberfläche). */
function verbrauchen(o, srv) {
  const wert = (l, k) => { const [id, p] = k.split("|"); const e = (l || []).find((x) => x.id === id);
    return p === "*" ? !!e : e ? (e[p] === undefined ? null : e[p]) : Symbol("fehlt"); };
  for (const [k, w] of [...srv.absichten[o.name]])
    if (T.gleich(wert(o.teil.basis.personen, k), w) && T.gleich(wert(personenVon(o), k), w)) srv.absichten[o.name].delete(k);
}

async function speichern(o, srv, rng, opt) {
  const r = await speichernRoh(o, srv, rng, opt);
  verbrauchen(o, srv);
  return r;
}

async function speichernRoh(o, srv, rng, { stoeren, verletzung, kennung, aufschieben = 0, spur = () => {} }) {
  const ab = srv.absichten[o.name];
  /* „Später entscheiden" (Review MITTEL-2): offene Fragen erst jetzt, nach weiteren Eingaben. */
  if (o.teil.konflikte.length) { entscheiden(o, srv, rng, verletzung); return "entschieden"; }
  const r = await W.teilSpeichern(o.teil, { bestand: o.bestand, neuester: () => o.bestand, durch: o.name, sitzung: `s-${o.name}`,
    neueKennung: kennung,
    senden: async (rumpf) => {
      const st = stoeren ? rng() : 1;
      spur(`   POST ${T.stabil(rumpf.kern)} stoerung=${st < 0.1 ? "fremd" : st < 0.15 ? "vorher" : st < 0.2 ? "nachher" : "-"} unklar=${T.stabil(o.teil.unklar)}`);
      if (st < 0.1) srv.fremdschreiben();              // Wettlauf: ein Dritter schreibt kurz vorher
      if (st >= 0.1 && st < 0.15) return { status: null, netz: true };   // nie angekommen
      return srv.post(rumpf, st >= 0.15 && st < 0.2 ? "nachher" : null);
    },
    holen: async () => { srv.gesehen(o.name); return srv.lesen(); },
    uebernehmen: (b) => { o.bestand = b; } });
  o.teil = r.teil;
  if (r.ergebnis === "neuLaden" || r.ergebnis === "voll" || r.ergebnis === "aus") verletzung(`I3 ${o.name}: unerwartet ${r.ergebnis}`);
  if (r.ergebnis === "gespeichert") {
    /* I2: Alles, was noch als Absicht offen ist, steht jetzt auf dem Server. */
    const map = new Map(srv.personen.map((e) => [e.id, e]));
    for (const [k, w] of ab) {
      const [id, p] = k.split("|");
      const ist = p === "*" ? map.has(id) : map.has(id) ? (map.get(id)[p] === undefined ? null : map.get(id)[p]) : Symbol("fehlt");
      if (!T.gleich(ist, w)) verletzung(`I2 ${o.name}: Absicht ${k}=${JSON.stringify(w)} verloren (Server ${String(typeof ist === "symbol" ? "Eintrag fehlt" : JSON.stringify(ist))})`);
    }
    ab.clear();
    srv.ruecknahmenPruefen(o.name, verletzung);
  }
  if (r.ergebnis === "konflikt") spur(`   Fragen ${T.stabil(o.teil.konflikte.map((f) => [f.id, f.meins, f.fremd]))}`);
  if (r.ergebnis === "konflikt" && rng() >= aufschieben) entscheiden(o, srv, rng, verletzung);
  return r.ergebnis;
}

async function lage(seed) {
  const rng = lcg(seed);
  const befunde = [];
  const verletzung = (t) => { if (befunde.length < 3) befunde.push(`Startwert ${seed}: ${t}`); };
  let k = 0;
  const kennung = () => `k${seed}-${String(++k).padStart(6, "0")}`;
  const srv = server(rng, verletzung);
  const o = [oberflaeche("A", srv), oberflaeche("B", srv)];
  /* Nur zur Fehlersuche: KD_SPUR=<Startwert> schreibt den Verlauf dieser Lage. */
  const spur = process.env.KD_SPUR === String(seed) ? (t) => console.log(t) : () => {};
  const zeig = () => spur(`  Server ${T.stabil(srv.personen)}\n  A ${T.stabil(personenVon(o[0]))} ab=${T.stabil([...srv.absichten.A])} rn=${T.stabil([...srv.ruecknahmen.A])}\n  B ${T.stabil(personenVon(o[1]))} ab=${T.stabil([...srv.absichten.B])}`);
  for (let schritt = 0; schritt < 30 && !befunde.length; schritt++) {
    const x = rng();
    const c = o[Math.floor(rng() * o.length)];
    if (x < 0.4) { eingeben(c, srv, rng); spur(`${schritt} ${c.name} eingeben`); }
    else if (x < 0.55) { srv.fremdschreiben(); spur(`${schritt} fremd`); }
    else spur(`${schritt} ${c.name} speichern → ${await speichern(c, srv, rng, { stoeren: true, verletzung, kennung, aufschieben: 0.3, spur })}`);
    zeig();
  }
  /* I3: ohne Störung kommt jede Oberfläche zur Ruhe. */
  for (const c of o) {
    let n = 0;
    while (!befunde.length && n < 12 && (await speichern(c, srv, rng, { stoeren: false, verletzung, kennung, spur })) !== "nichts") { n++; spur(`Ruhe ${c.name} ${n}`); zeig(); }
    if (n >= 12) verletzung(`I3 ${c.name}: nach 12 Speichervorgängen nicht zur Ruhe`);
    for (const [kk, w] of srv.absichten[c.name]) if (!T.gleich(srv.wert(kk), w)) verletzung(`I2 ${c.name}: Absicht am Ende nicht auf dem Server ${kk}=${JSON.stringify(w)}`);
    srv.ruecknahmenPruefen(c.name, verletzung);
  }
  return { befunde, verluste: srv.verluste };
}

describe("M Modell: zwei Oberflächen + Fremdschreiber gegen simulierten Teilweg-Server", () => {
  it("I1–I3 halten über 3000 Lagen (feste Startwerte)", async () => {
    const befunde = [];
    let verluste = 0;
    for (let seed = 1; seed <= 3000 && befunde.length < 3; seed++) {
      const r = await lage(seed);
      befunde.push(...r.befunde);
      verluste += r.verluste;
    }
    expect(befunde).toEqual([]);
    expect(verluste, "verlorene Antworten kamen vor (ABA-Pfad geprüft)").toBeGreaterThan(20);
  }, 300000);
});
