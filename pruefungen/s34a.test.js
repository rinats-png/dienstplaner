/* § 34a GewO (Betreiberentscheidung 12.12.2026, Abschnitt 4): tätigkeitsbezogene Prüfung, nur neue Einteilungen gesperrt. */
import { describe, it, expect } from "vitest";
import { s34aFehlt, s34aEinrichten, s34aAktiv } from "../server/lib/s34a.mjs";
import { s34aZusammen } from "../server/lib/s34a-rechte.mjs";
import { einteilungsBefunde, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { s34aBestand } from "../server/lib/s34a-bestand.mjs";
import { schutzKonfliktMitteilungen } from "../server/lib/bestaetigungen.mjs";
import { mandantAnlegen } from "../src/lib/mandant-anlage.js";

const HEUTE = "2026-12-14";
const neuerBetrieb = (branche = "sicherheit") => baueLeerenBetrieb({ name: "Wache", branche }).mandanten[0];
const person = (id, extra = {}) => ({ id, vorname: "A", nachname: id, rolle: "mitarbeiter", eintritt: "2026-01-01", austritt: null,
  status: "aktiv", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], qualifikationen: [], qualNachweise: [], ...extra });
const marke = (m, k) => m.qualifikationen.find((q) => q.s34a === k);
const mitNachweisen = (m, p, ...arten) => ({ ...p, qualifikationen: arten.map((k) => marke(m, k).id),
  qualNachweise: arten.map((k) => ({ qualId: marke(m, k).id, ablauf: null, datei: k.startsWith("gleich") ? "Abschluss IHK" : null, vorhanden: true })) });
const fehlt = (m, p, art) => s34aFehlt(m, p, { id: "F", s34a: art }, (qid) => qualGueltig(m, p, qid, HEUTE));

describe("§ 34a: neue Betriebe", () => {
  it("Sicherheit und Leitstelle prüfen von Anfang an, andere Branchen nicht", () => {
    for (const b of ["sicherheit", "leitstelle"]) {
      const m = neuerBetrieb(b);
      expect(s34aAktiv(m)).toBe(true);
      for (const k of ["zuverlaessigkeit", "unterrichtung", "sachkunde", "gleichUnterrichtung", "gleichSachkunde"]) expect(marke(m, k)).toBeTruthy();
    }
    expect(s34aAktiv(neuerBetrieb("pflege"))).toBe(false);
    expect(s34aAktiv(mandantAnlegen({ name: "W", branche: "sicherheit" }))).toBe(true);
    expect(s34aAktiv(mandantAnlegen({ name: "W", branche: "handel" }))).toBe(false);
  });
});

describe("§ 34a: was verlangt wird", () => {
  const m = neuerBetrieb();
  it("verwaltende Tätigkeit ist frei, nicht eingeordnet gilt als Bewachung", () => {
    expect(fehlt(m, person("p"), "keine")).toBeNull();
    expect(fehlt(m, person("p"), undefined)).toMatchObject({ art: "bewachung", offen: true });
    expect(s34aFehlt(m, person("p"), { id: "R", form: "ruf" }, () => false)).toBeNull();
  });
  it("Unterrichtung genügt nur ohne Sachkundepflicht; ohne Zuverlässigkeit nie", () => {
    const p = mitNachweisen(m, person("p"), "zuverlaessigkeit", "unterrichtung");
    expect(fehlt(m, p, "bewachung")).toBeNull();
    expect(fehlt(m, p, "sachkunde").fehlt).toHaveLength(1);
    expect(fehlt(m, mitNachweisen(m, person("p"), "sachkunde"), "bewachung").fehlt[0]).toContain("Zuverlässigkeit");
    expect(fehlt(m, mitNachweisen(m, person("p"), "zuverlaessigkeit", "gleichSachkunde"), "sachkunde")).toBeNull();
  });
  it("gleichwertig nur mit Fundstelle", () => {
    const p = mitNachweisen(m, person("p"), "zuverlaessigkeit", "gleichUnterrichtung");
    p.qualNachweise = p.qualNachweise.map((n) => ({ ...n, datei: null, vorhanden: n.qualId === marke(m, "zuverlaessigkeit").id }));
    expect(fehlt(m, p, "bewachung")).not.toBeNull();
  });
});

describe("§ 34a: Durchsetzung im Schreibweg", () => {
  const basis = () => {
    const m = neuerBetrieb();
    return { ...m, personen: [person("p1"), mitNachweisen(m, person("p2"), "zuverlaessigkeit", "unterrichtung")] };
  };
  const mit = (m, abw) => ({ ...m, abweichungen: abw });
  const pruefe = (a, n) => fachpruefungUebermittlung(a, n, HEUTE);

  it("sperrt die neue Einteilung ohne Nachweis, lässt Nachweis und Verwaltung zu", () => {
    const m = basis();
    expect(pruefe(m, mit(m, { [`p1|${HEUTE}`]: "F" })).sperre).toContain("§ 34a");
    expect(pruefe(m, mit(m, { [`p2|${HEUTE}`]: "F" }))).toBeNull();
    const v = { ...m, dienstarten: m.dienstarten.map((d) => (d.id === "F" ? { ...d, s34a: "keine" } : d)) };
    expect(pruefe(v, mit(v, { [`p1|${HEUTE}`]: "F" }))).toBeNull();
  });
  it("kein rückwirkendes Sperren beim Aktivieren; ein Dienstwechsel ist eine neue Einteilung", () => {
    const m = basis();
    const aus = mit({ ...m, einstellungen: { ...m.einstellungen, s34a: undefined } }, { [`p1|${HEUTE}`]: "F" });
    const an = mit(m, aus.abweichungen);
    expect(pruefe(aus, an)).toBeNull();
    expect(pruefe(an, mit(m, { [`p1|${HEUTE}`]: "S" })).sperre).toContain("§ 34a");
  });
  it("Personalanlage bleibt möglich; Dienste aus der Schichtfolge werden gemeldet", () => {
    const m = { ...basis(), zyklus: { wochen: 1, tage: new Array(7).fill("F") }, personen: [] };
    const r = pruefe(m, { ...m, personen: [person("neu")] });
    expect(r.sperre).toBeUndefined();
    expect(r.konflikte).toEqual([expect.objectContaining({ personId: "neu", art: "s34a" })]);
  });
  it("die Prüfung im Warndialog ist dieselbe", () => {
    const m = basis();
    const b = einteilungsBefunde(m, m.personen[0], m.dienstarten[0], HEUTE, { dienstAm: () => null, alleinOhnePartner: () => false, heute: HEUTE });
    expect(b.find((x) => x.regel === "bewachungNachweis")).toMatchObject({ stufe: "recht" });
  });
});

describe("§ 34a: Schreibrechte", () => {
  const m = neuerBetrieb();
  const alt = { ...m, personen: [person("p1")] };
  const planung = { darfOrgEdit: false, person: "x", heute: HEUTE };
  it("abschalten geht nicht, aktivieren nur die Leitung", () => {
    const aus = { ...alt, einstellungen: { ...alt.einstellungen, s34a: { aktiv: false } } };
    expect(s34aZusammen(alt, aus, { ...planung, darfOrgEdit: true }).grund).toBeTruthy();
    const ohne = { ...alt, einstellungen: { ...alt.einstellungen, s34a: undefined } };
    expect(s34aZusammen(ohne, alt, planung).grund).toBeTruthy();
    expect(s34aZusammen(ohne, alt, { ...planung, darfOrgEdit: true }).mandant.einstellungen.s34a).toEqual({ aktiv: true, seit: HEUTE, von: "x" });
    expect(s34aZusammen(alt, ohne, planung).mandant.einstellungen.s34a).toEqual(alt.einstellungen.s34a);
  });
  it("Einordnung, Nachweise und Nachweisarten ändert nur die Leitung", () => {
    const einordnung = { ...alt, dienstarten: alt.dienstarten.map((d) => ({ ...d, s34a: "keine" })) };
    const nachweis = { ...alt, personen: [mitNachweisen(m, person("p1"), "zuverlaessigkeit")] };
    const arten = { ...alt, qualifikationen: alt.qualifikationen.map((q) => (q.kurz === "EH" ? { ...q, s34a: "sachkunde" } : q)) };
    for (const neu of [einordnung, nachweis, arten]) {
      expect(s34aZusammen(alt, neu, planung).grund).toBeTruthy();
      expect(s34aZusammen(alt, neu, { ...planung, darfOrgEdit: true }).grund).toBeUndefined();
    }
    expect(s34aZusammen(alt, alt, planung).grund).toBeUndefined();
  });
});

describe("§ 34a: Bestandsbetrieb einrichten", () => {
  it("erkennt vorhandene Qualifikationen, ergänzt fehlende, ist wiederholbar", () => {
    const m = { id: "m", branche: "sicherheit", einstellungen: {}, qualifikationen: [
      { id: "q1", name: "Sachkunde §34a", harteSperre: true }, { id: "q2", name: "Erste Hilfe" }] };
    const e = s34aEinrichten(m, { seit: HEUTE });
    expect(marke(e, "sachkunde")).toMatchObject({ id: "q1", harteSperre: false });
    expect(new Set(e.qualifikationen.map((q) => q.id)).size).toBe(e.qualifikationen.length);
    expect(s34aEinrichten(e).qualifikationen).toEqual(e.qualifikationen);
  });
});

describe("§ 34a: Konfliktmitteilung", () => {
  it("lässt den Namen unverändert; „ab“ steht nur beim § 34a-Hinweis vor dem Datum", () => {
    const m = { personen: [person("p1", { vorname: "Zainab", nachname: "Ali" }), person("l", { rolle: "leitung" })], nachrichten: [] };
    const text = (art) => schutzKonfliktMitteilungen(m, m, [{ personId: "p1", datum: HEUTE, art }], "l").nachrichten[0].text;
    expect(text(undefined)).toContain("Zainab Ali · 14.12.2026");
    expect(text("s34a")).toContain("Zainab Ali · ab 14.12.2026");
  });
});

describe("§ 34a: Bestandsprüfung", () => {
  it("nennt Person, Dienst und fehlenden Nachweis, ohne den Betrieb zu ändern", () => {
    const n = neuerBetrieb();
    const m = { ...n, einstellungen: { ...n.einstellungen, s34a: undefined }, personen: [person("p1")],
      abweichungen: { [`p1|${HEUTE}`]: "F", "p1|2027-09-01": "N" } };
    const vorher = JSON.stringify(m);
    const b = s34aBestand(m, HEUTE);
    expect(b.personen).toEqual([expect.objectContaining({ personId: "p1", anzahl: 2, erster: HEUTE, letzter: "2027-09-01" })]);
    expect(b.offeneDienstarten.length).toBeGreaterThan(0);
    expect(JSON.stringify(m)).toBe(vorher);
  });
});
