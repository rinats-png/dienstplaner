/* Ruhezeit nach geteiltem Dienst: Befunde und Vorschläge der Engine (§ 5 Abs. 1 ArbZG, ab Ende des letzten Abschnitts).
   Seit der Betreiberentscheidung 12.12.2026 (Abschnitt 3) meldet die Einsatzprüfung (fachpruefung.mjs) den Befund selbst:
   deutliche Warnung (Stufe recht, Bestätigung im Warndialog), keine Sperre, vom Server beim Speichern nicht durchgesetzt. */
import { describe, it, expect } from "vitest";
import { hindernisBefunde, ersatzVorschlaege, stufeRang, RUHE_GETEILT } from "../server/lib/engine/einsatz.mjs";
import { ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { lueckenUrsache } from "../server/lib/engine/luckenursache.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { BEFUND_KATALOG, SERVER_REGELN, sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { folgenPruefen } from "../src/lib/planhilfen.js";
import { planeMonat } from "../src/lib/fachlogik.js";

/* G: 08:00–12:00 und 18:00–22:00; OHNE: derselbe erste Abschnitt. Bis zum Frühdienst 06:00: 8 h statt scheinbar 18 h. */
const G = { id: "g", name: "Geteilt", kurz: "G", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "18:00", ende: "22:00" } };
const OHNE = { id: "g", name: "Geteilt", kurz: "G", start: "08:00", ende: "12:00", pause: 0 };
const F = { id: "f", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 };
const VOR = "2027-03-01", TAG = "2027-03-02";   // Zukunft: der Planer setzt nur künftige Tage

const je = (n) => ({ mindest: { mo_do: n, fr: n, sa: n, so: n }, soll: { mo_do: n, fr: n, sa: n, so: n } });
const person = (id) => ({ id, vorname: "P", nachname: id, einheitId: "e1", qualifikationen: [], rolle: "mitarbeiter", stunden: 40 });
const betrieb = (erster = G, extra = {}) => ({
  id: "m1", bundesland: "HE", einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, wochenstunden: 40 },
  einheiten: [{ id: "e1", name: "Team" }], qualifikationen: [], dienstarten: [{ ...erster, ...je(0) }, { ...F, ...je(1) }],
  personen: [person("a")], abwesenheiten: [], abweichungen: { [`a|${VOR}`]: "g" }, erfassung: {}, ...extra,
});
const befunde = (m, d = TAG, dienst = m.dienstarten[1]) => hindernisBefunde(m, m.personen[0], d, dienst);
const kurz = (l) => l.filter((b) => b.regel === RUHE_GETEILT);

describe("Befund nach geteiltem Dienst", () => {
  it("Warnung (Stufe recht) in beide Richtungen; sperrt nie und steht nicht in der Durchsetzung", () => {
    const [b] = kurz(befunde(betrieb()));
    expect(b).toMatchObject({ stufe: "recht", sperrt: false, quelle: "§ 5 Abs. 1 ArbZG", tag: VOR, entspricht: "ruhezeitGesetz" });
    expect(b.text).toContain("8,0 h");
    const danach = betrieb(G, { abweichungen: { [`a|${TAG}`]: "f" } });
    expect(kurz(befunde(danach, VOR, danach.dienstarten[0]))).toHaveLength(1);
    expect(BEFUND_KATALOG[RUHE_GETEILT]).toMatchObject({ stufe: "recht", sperrt: false });
    expect(sperrtBefund(RUHE_GETEILT)).toBe(false);
    expect(SERVER_REGELN).not.toContain(RUHE_GETEILT);
    expect(befunde(betrieb()).filter((x) => x.sperrt)).toEqual([]);
    expect(befunde(betrieb()).filter((x) => stufeRang(x.stufe) >= 2).map((x) => x.regel)).toEqual([RUHE_GETEILT]);
  });
  it("die Einsatzprüfung rechnet ab dem letzten Abschnitt: ruhezeitGeteilt statt der sperrenden ruhezeitGesetz", () => {
    const m = betrieb();
    const fach = einteilungsBefunde(m, m.personen[0], m.dienstarten[1], TAG, { dienstAm: (p, t) => m.abweichungen[`${p.id}|${t}`] || null });
    expect(fach.filter((x) => /ruhezeit/.test(x.regel)).map((x) => x.regel)).toEqual([RUHE_GETEILT]);
  });
  it("ohne zweiten Abschnitt bleibt alles wie zuvor", () => {
    const m = betrieb(OHNE);
    expect(kurz(befunde(m))).toEqual([]);
    expect(ersatzVorschlaege(m, TAG, "f")[0]).toMatchObject({ moeglich: true, hindernisse: [] });
    expect(ersatzVorschlaege(m, TAG, "f")[0]).not.toHaveProperty("ruheGeteilt");
  });
  it("im abgeschlossenen Monat kein neuer Befund", () => {
    const zu = betrieb(G, { monatsabschluss: { "2027-03": { abgeschlossen: true } } });
    expect(kurz(befunde(zu))).toEqual([]);
  });
});

describe("Vorschläge nach geteiltem Dienst", () => {
  it("Ersatzsuche: nicht möglich, als Near-Miss beziffert, ohne doppelten Hinweis", () => {
    const [k] = ersatzVorschlaege(betrieb(), TAG, "f");
    expect(k).toMatchObject({ moeglich: false, ruheGeteilt: true });
    expect(k.gruende.filter((g) => /Ruhezeit/.test(g))).toEqual([]);
    const r = ersatzKandidaten(betrieb(), TAG, "f");
    expect(r.direkt).toEqual([]);
    expect(r.nahe[0]).toMatchObject({ personId: "a", hinderung: "ruhezeitGesetz", spielraumMin: 180 });
  });
  it("Lückenursache nennt die gesetzliche Ruhezeit statt „direkt möglich“", () => {
    const u = lueckenUrsache(betrieb(), TAG, "f");
    expect(u.direkt).toBe(0);
    expect(u.hindernisse).toEqual([{ regel: "ruhezeitGesetz", personen: 1 }]);
  });
  it("Planer schlägt den Frühdienst nach dem geteilten Dienst nicht vor", () => {
    /* Nur der Tag nach dem geteilten Dienst ist zu planen: an allen übrigen abwesend. */
    const nur = { abwesenheiten: [{ id: "u", personId: "a", art: "urlaub", von: "2027-03-03", bis: "2027-03-31", status: "genehmigt" }] };
    const vorschlag = (dienst) => planeVorschlag(betrieb(dienst, nur), "2027-03", { freigabe: true }).gesetzt.some((e) => e.datum === TAG && e.dienstId === "f");
    expect(vorschlag(OHNE)).toBe(true);
    expect(vorschlag(G)).toBe(false);
  });
  it("„Monat füllen“ setzt ihn dort auch nicht", () => {
    const m = (dienst) => betrieb(dienst, { abwesenheiten: [{ id: "u", personId: "a", art: "urlaub", von: "2027-03-03", bis: "2027-03-31", status: "genehmigt" }] });
    const gesetzt = (dienst) => planeMonat(m(dienst), "2027-03").abweichungen[`a|${TAG}`];
    expect(gesetzt(OHNE)).toBe("f");
    expect(gesetzt(G)).toBeUndefined();
  });
  it("Folgenwarnung nennt den Vortag nur einmal", () => {
    const m = betrieb();
    expect(folgenPruefen(m, m.personen[0], TAG, "f").hinweise.filter((h) => /Ruhezeit/.test(h.text))).toHaveLength(1);
  });
});
