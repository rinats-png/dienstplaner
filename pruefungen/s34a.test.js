/* § 34a GewO (Betreiberentscheidung 12.12.2026, Abschnitt 4): tätigkeitsbezogene Prüfung, nur neue Einteilungen gesperrt. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { s34aFehlt, s34aEinrichten, s34aAktiv } from "../server/lib/s34a.mjs";
import { s34aZusammen } from "../server/lib/s34a-rechte.mjs";
import { einteilungsBefunde, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { s34aBestand, s34aSchichtfolge } from "../server/lib/s34a-bestand.mjs";
import { istStunden, stundenkonto, personTag } from "../server/lib/engine/plan.mjs";
import { schutzKonfliktMitteilungen } from "../server/lib/bestaetigungen.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { mandantAnlegen } from "../src/lib/mandant-anlage.js";
import { urlaubskonto } from "../src/lib/fachlogik.js";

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
  const folge = () => ({ ...basis(), anker: HEUTE, zyklus: { wochen: 1, tage: new Array(7).fill("F") }, personen: [] });
  it("Personalanlage bleibt möglich; ohne Nachweis ruht die Schichtfolge, auch gegen ältere Kopien", () => {
    const m = folge();
    const r = s34aSchichtfolge(m, { ...m, personen: [person("neu")] }, HEUTE);
    expect(r.mandant.personen[0]).toMatchObject({ imSchichtdienst: false, s34aRuht: true });
    expect(r.konflikte).toEqual([expect.objectContaining({ personId: "neu", art: "s34a" })]);
    expect(pruefe(m, r.mandant)).toBeNull();
    const alt = s34aSchichtfolge(r.mandant, { ...r.mandant, personen: [person("neu")] }, HEUTE);
    expect(alt.mandant.personen[0]).toMatchObject({ imSchichtdienst: false, s34aRuht: true });
    const mit = mitNachweisen(m, r.mandant.personen[0], "zuverlaessigkeit", "unterrichtung");
    const frei = s34aSchichtfolge(r.mandant, { ...r.mandant, personen: [{ ...mit, imSchichtdienst: true }] }, HEUTE);
    expect(frei.mandant.personen[0]).toMatchObject({ imSchichtdienst: true });
    expect(frei.mandant.personen[0].s34aRuht).toBeUndefined();
    /* Ohne den Schritt davor sperrt die Prüfung selbst. */
    expect(pruefe(m, { ...m, personen: [person("neu")] }).sperre).toContain("§ 34a");
  });
  it("Abwesenheit aufheben über altem Dienst bleibt möglich; unter Abwesenheit entsteht kein neuer", () => {
    const weg = [{ personId: "p1", art: "krank", von: HEUTE, bis: HEUTE }];
    const b = basis();
    const alt = { ...mit(b, { [`p1|${HEUTE}`]: "F" }), abwesenheiten: weg };
    expect(pruefe(alt, { ...alt, abwesenheiten: [] })).toBeNull();
    const m = { ...folge(), personen: [person("p1", { zugehoerigkeit: [] })], abwesenheiten: weg };
    const versetzt = { ...m, personen: [person("p1")] };
    expect(pruefe(m, versetzt).sperre).toContain("§ 34a");
    expect(s34aBestand(alt, HEUTE).personen[0]).toMatchObject({ anzahl: 1, abwesend: 1 });
  });
  it("auch ohne Zeiten an der Dienstart wird die neue Einteilung gesperrt", () => {
    const m = basis();
    const n = { ...m, dienstarten: m.dienstarten.map((d) => (d.id === "F" ? { ...d, start: null, ende: null } : d)) };
    expect(pruefe(n, mit(n, { [`p1|${HEUTE}`]: "F" })).sperre).toContain("§ 34a");
  });
  it("ein Wechsel, der erst hinter dem Horizont beginnt, wird schon beim Speichern geprüft", () => {
    const m = { ...folge(), personen: [person("p1", { zugehoerigkeit: [] })] };
    expect(pruefe(m, { ...m, personen: [person("p1", { zugehoerigkeit: [{ ab: "2027-09-01", einheitId: "e1" }] })] }).sperre).toContain("§ 34a");
  });
  it("der Schreibweg selbst: neue Person ohne Nachweis wird gespeichert, die Schichtfolge ruht", () => {
    const bestand = baueLeerenBetrieb({ name: "Wache", branche: "sicherheit" });
    const b = { ...bestand, mandanten: [{ ...bestand.mandanten[0], zyklus: { wochen: 1, tage: new Array(7).fill("F") },
      personen: [person("l", { rolle: "leitung", bereich: "ALLE", imSchichtdienst: false })] }] };
    const neu = { ...b, mandanten: [{ ...b.mandanten[0], personen: [...b.mandanten[0].personen, person("neu", { bereich: "e1" })] }] };
    const r = zusammenfuehren(b, neu, { rolle: "leitung", person: "l", betrieb: 0, bereich: "ALLE" });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].personen.find((p) => p.id === "neu")).toMatchObject({ imSchichtdienst: false, s34aRuht: true });
    expect(r.mandanten[0].nachrichten.some((n) => n.titel.includes("§ 34a"))).toBe(true);
  });
  it("Schreibweg: nach Erfassen der Nachweise gilt der Schichtdienst wieder; bewusst „aus“ bleibt", () => {
    const bestand = baueLeerenBetrieb({ name: "Wache", branche: "sicherheit" });
    const wer = { rolle: "leitung", person: "l", betrieb: 0, bereich: "ALLE" };
    const b = { ...bestand, mandanten: [{ ...bestand.mandanten[0], zyklus: { wochen: 1, tage: new Array(7).fill("F") },
      personen: [person("l", { rolle: "leitung", bereich: "ALLE", imSchichtdienst: false }), person("aus", { bereich: "e1", imSchichtdienst: false })] }] };
    const mitPerson = (x, p) => ({ ...x, mandanten: [{ ...x.mandanten[0], personen: [...x.mandanten[0].personen.filter((q) => q.id !== p.id), p] }] });
    const speichern = (alt, neu) => {
      const r = zusammenfuehren(alt, neu, wer);
      expect(r.verweigert).toBeUndefined();
      return { ...alt, mandanten: r.mandanten };
    };
    const von = (x, id) => x.mandanten[0].personen.find((p) => p.id === id);
    const angelegt = speichern(b, mitPerson(b, person("neu", { bereich: "e1" })));
    const m = angelegt.mandanten[0];
    const halb = speichern(angelegt, mitPerson(angelegt, mitNachweisen(m, von(angelegt, "neu"), "zuverlaessigkeit")));
    expect(von(halb, "neu")).toMatchObject({ imSchichtdienst: false, s34aRuht: true });
    const voll = speichern(halb, mitPerson(halb, mitNachweisen(m, von(halb, "neu"), "zuverlaessigkeit", "unterrichtung")));
    expect(von(voll, "neu").imSchichtdienst).toBe(true);
    expect(von(voll, "neu").s34aRuht).toBeUndefined();
    /* Eine Kopie von davor (Merker, „aus“) schaltet nicht wieder ab. */
    const kopie = speichern(voll, mitPerson(voll, { ...von(voll, "neu"), imSchichtdienst: false, s34aRuht: true }));
    expect(von(kopie, "neu").imSchichtdienst).toBe(true);
    const nachweise = speichern(voll, mitPerson(voll, mitNachweisen(m, von(voll, "aus"), "zuverlaessigkeit", "unterrichtung")));
    expect(von(nachweise, "aus").imSchichtdienst).toBe(false);
  });
  it("Nachweise wirken erst ab dem Erfassungstag: Plan, Stunden und Konto davor bleiben", () => {
    const leer = neuerBetrieb();
    const m = { ...leer, zyklus: { wochen: 1, tage: new Array(7).fill("F") } };
    const ruht = s34aSchichtfolge(m, { ...m, personen: [person("neu", { bereich: "e1" })] }, HEUTE).mandant;
    const mit = mitNachweisen(m, ruht.personen[0], "zuverlaessigkeit", "unterrichtung");
    /* Ein vom Client gesetzter Stichtag zählt nicht. */
    const frei = s34aSchichtfolge(ruht, { ...ruht, personen: [{ ...mit, schichtdienstAb: "2026-01-01" }] }, HEUTE).mandant;
    const [vor, nach] = [ruht.personen[0], frei.personen[0]];
    expect(nach).toMatchObject({ imSchichtdienst: true, schichtdienstAb: HEUTE });
    for (const ym of ["2026-01", "2026-11"]) {
      expect(istStunden(frei, nach, ym)).toEqual(istStunden(ruht, vor, ym));
      expect(stundenkonto(frei, nach, ym)).toBe(stundenkonto(ruht, vor, ym));
    }
    expect(personTag(frei, nach, "2026-12-13").dienstId).toBeNull();
    expect(personTag(frei, nach, HEUTE).dienstId).toBe("F");
    /* Spätere Speicherungen behalten den Stichtag, auch aus Kopien ohne das Feld. */
    const { schichtdienstAb, ...kopie } = nach;
    expect(s34aSchichtfolge(frei, { ...frei, personen: [kopie] }, "2027-01-05").mandant.personen[0].schichtdienstAb).toBe(HEUTE);
  });
  it("Abwesenheit vor dem Erfassungstag: Gutschrift und Urlaubsstand nach der Arbeitszeitverteilung bleiben", () => {
    const leer = neuerBetrieb();
    const m = { ...leer, zyklus: { wochen: 1, tage: new Array(7).fill("F") },
      abwesenheiten: [{ id: "a1", personId: "neu", art: "urlaub", von: "2026-11-02", bis: "2026-11-08" }] };
    const neu = person("neu", { bereich: "e1", wochenstunden: 40, urlaubsanspruch: 30, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2, 3] }] });
    const ruht = s34aSchichtfolge(m, { ...m, personen: [neu] }, HEUTE).mandant;
    const frei = s34aSchichtfolge(ruht, { ...ruht, personen: [mitNachweisen(m, ruht.personen[0], "zuverlaessigkeit", "unterrichtung")] }, HEUTE).mandant;
    const [vor, nach] = [ruht.personen[0], frei.personen[0]];
    expect(nach.schichtdienstAb).toBe(HEUTE);
    expect(istStunden(ruht, vor, "2026-11").gutgeschrieben).toBe(40);
    expect(istStunden(frei, nach, "2026-11")).toEqual(istStunden(ruht, vor, "2026-11"));
    expect(stundenkonto(frei, nach, "2026-11")).toBe(stundenkonto(ruht, vor, "2026-11"));
    expect(urlaubskonto(frei, nach, 2026)).toEqual(urlaubskonto(ruht, vor, 2026));
  });
  it("Schreibweg: sperrt eine Schutzregel die Schichtfolge, wird der Nachweis trotzdem gespeichert", () => {
    const bestand = baueLeerenBetrieb({ name: "Wache", branche: "sicherheit" });
    const wer = { rolle: "leitung", person: "l", betrieb: 0, bereich: "ALLE" };
    const chef = person("l", { rolle: "leitung", bereich: "ALLE", imSchichtdienst: false });
    const m = { ...bestand.mandanten[0], zyklus: { wochen: 1, tage: new Array(7).fill("N") }, personen: [chef] };
    const b = { ...bestand, mandanten: [m] };
    const jung = person("neu", { bereich: "e1", geburtsdatum: "2010-01-01" });
    const r = zusammenfuehren(b, { ...b, mandanten: [{ ...m, personen: [chef, jung] }] }, wer);
    const mit = mitNachweisen(m, r.mandanten[0].personen[1], "zuverlaessigkeit", "unterrichtung");
    const r2 = zusammenfuehren({ ...b, mandanten: r.mandanten }, { ...b, mandanten: [{ ...r.mandanten[0], personen: [chef, mit] }] }, wer);
    expect(r2.verweigert).toBeUndefined();
    expect(r2.mandanten[0].personen[1]).toMatchObject({ imSchichtdienst: false, s34aRuht: true, qualifikationen: mit.qualifikationen });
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
    const leitung = { ...planung, darfOrgEdit: true };
    expect(s34aZusammen(ohne, alt, leitung).grund).toContain("Bestätigung");
    const ja = { ...alt, einstellungen: { ...alt.einstellungen, s34a: { aktiv: true, bestaetigt: true, von: "erfunden" } } };
    expect(s34aZusammen(ohne, ja, leitung).mandant.einstellungen.s34a).toEqual({ aktiv: true, seit: HEUTE, von: "x", bestaetigt: true });
    expect(s34aZusammen(alt, { ...alt, einstellungen: null }, leitung).grund).toBeTruthy();
    expect(s34aZusammen(alt, ohne, planung).mandant.einstellungen.s34a).toEqual(alt.einstellungen.s34a);
  });
  it("Form „Rufbereitschaft“ ist keine Hintertür", () => {
    const ruf = { ...alt, dienstarten: alt.dienstarten.map((d) => (d.id === "F" ? { ...d, form: "ruf" } : d)) };
    expect(s34aZusammen(alt, ruf, planung).grund).toBeTruthy();
    expect(s34aZusammen(ruf, alt, planung).grund).toBeTruthy();
    expect(s34aZusammen(alt, { ...alt, dienstarten: [...alt.dienstarten, { id: "R", form: "ruf" }] }, planung).grund).toBeTruthy();
  });
  it("Wer und Wann an Nachweisen setzt der Server", () => {
    const k = { ...planung, darfOrgEdit: true, jetzt: "2026-12-14T08:00:00.000Z" };
    const p = mitNachweisen(m, person("p1"), "zuverlaessigkeit");
    p.qualNachweise = [{ ...p.qualNachweise[0], erfasstVon: "erfunden" }];
    const gespeichert = s34aZusammen(alt, { ...alt, personen: [p] }, k).mandant;
    expect(gespeichert.personen[0].qualNachweise[0]).toMatchObject({ erfasstVon: "x", erfasstAm: k.jetzt });
    const nochmal = s34aZusammen(gespeichert, { ...gespeichert, personen: [p] }, { ...k, person: "y" }).mandant;
    expect(nochmal.personen[0].qualNachweise).toEqual(gespeichert.personen[0].qualNachweise);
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

describe("§ 34a: Bestandsbericht in der Oberfläche", () => {
  it("nennt eine einzelne Person in der Einzahl", () => {
    const leer = neuerBetrieb();
    const m = { ...leer, personen: [person("p1")], abweichungen: { "p1|2999-01-01": "F" } };
    expect(s34aBestand(m, HEUTE)).toMatchObject({ einteilungen: 1 });
    const quelle = readFileSync(new URL("../src/ansichten/s34a.jsx", import.meta.url), "utf8");
    expect(quelle).toContain('bericht.personen.length === 1 ? "Person" : "Personen"');
  });
});
