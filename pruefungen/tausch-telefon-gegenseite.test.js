/* ==========================================================================
   TAUSCH AM TELEFON: GEGENSEITE WÄHLEN

   Am Telefon (Mein Plan → Tag → „Tausch für diesen Tag suchen“) konnten Beschäftigte nur ein offenes Gesuch für alle
   einstellen. Jetzt wählen sie wie am Rechner (Tauschbörse „Gesuch einstellen“) optional eine Gegenseite. Der Antrag geht den
   Weg des Rechners (akt.stelleAntrag); Rolle, Betrieb und Regelwerk prüft weiter der Server, die Auswahl ist nur Anzeige.

   Aufruf: npx vitest run pruefungen/tausch-telefon-gegenseite.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MPlan } from "../src/ansichten/mobil.jsx";
import { TauschFrageTelefon, TauschStandTelefon, tauschPartnerKandidaten, tauschSenden } from "../src/ansichten/tauschboerse.jsx";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10);
const person = (id, nachname, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle, bereich: "e1",
  funktion: "Fachkraft", austritt: null, qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const arten = [{ id: "F", name: "Frueh", kurz: "F", farbe: "#336699", pause: 30, start: "06:00", ende: "14:00" },
  { id: "S", name: "Spaet", kurz: "S", farbe: "#336699", pause: 30, start: "14:00", ende: "22:00" }];
const betrieb = (anfragen = [], personen) => ({ id: "b1", name: "Probehaus", bundesland: "BY",
  personen: personen || [person("p1", "Ahorn"), person("p2", "Birke"), person("p3", "Cedern"), person("p4", "Dorn", "mitarbeiter", { imSchichtdienst: false }),
    person("p5", "Esche", "mitarbeiter", { austritt: "2021-01-01" }), person("p9", "Planer", "planer")],
  dienstarten: arten, abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" }, einstellungen: {}, erfassung: {}, abwesenheiten: [],
  zyklus: { tage: [] }, anker: TAG, qualifikationen: [], einheiten: [{ id: "e1", name: "E" }], nachrichten: [], selbstplanung: [], notrufe: [],
  wuensche: [], ausschreibungen: [], freigaben: { [TAG.slice(0, 7)]: { stand: 1, abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" } } }, anfragen });
const sitz = (m, id, rolle = "mitarbeiter") => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle });
const gewaehlt = (zusatz = {}) => ({ datum: TAG, t: { dienstId: "F" }, frage: true, ...zusatz });

/* Baum eines Bausteins ohne Hooks: Elemente mit Eigenschaft suchen. */
function finde(knoten, pruef, aus = []) {
  if (Array.isArray(knoten)) { knoten.forEach((k) => finde(k, pruef, aus)); return aus; }
  if (!knoten || typeof knoten !== "object" || !knoten.props) return aus;
  if (pruef(knoten)) aus.push(knoten);
  finde(knoten.props.children, pruef, aus);
  return aus;
}
const text = (k) => (k === null || k === undefined || typeof k === "boolean" ? "" : Array.isArray(k) ? k.map(text).join("")
  : typeof k === "object" ? text(k.props && k.props.children) : String(k));
const frage = (m, id, g, extra = {}) => h(TauschFrageTelefon, { sitz: sitz(m, id), akt: {}, gewaehlt: g, setGewaehlt: () => {}, abbrechenRef: null, ...extra });

describe("Auswahl der Gegenseite (wie am Rechner)", () => {
  it("zur Wahl stehen andere aktive Personen im Schichtdienst, nicht die eigene Person, nicht Ausgetretene", () => {
    const m = betrieb();
    expect(tauschPartnerKandidaten(m, m.personen[0], TAG).map((p) => p.id)).toEqual(["p2", "p3", "p9"]);
  });
  it("die Rückfrage zeigt das Feld „Tauschpartner“ mit allen Kandidaten und „offenes Gesuch für alle“", () => {
    const html = renderToStaticMarkup(frage(betrieb(), "p1", gewaehlt()));
    expect(html).toContain("Tauschpartner (optional)");
    expect(html).toContain("— offenes Gesuch für alle —");
    for (const n of ["Birke, V", "Cedern, V"]) expect(html).toContain(n);
    for (const n of ["Ahorn, V", "Dorn, V", "Esche, V"]) expect(html).not.toContain(n);
  });
  it("ohne Auswahl: der bisherige Text für das offene Gesuch und „Jetzt veröffentlichen“", () => {
    const html = renderToStaticMarkup(frage(betrieb(), "p1", gewaehlt()));
    expect(html).toContain("Tauschgesuch veröffentlichen? Es ist sofort sichtbar: Alle im Betrieb");
    expect(html).toContain("Jetzt veröffentlichen");
    expect(html).not.toContain("Anfrage senden");
  });
  it("mit Auswahl: Text und Knopf der Anfrage an die gewählte Person — nicht „für alle sichtbar“", () => {
    const html = renderToStaticMarkup(frage(betrieb(), "p1", gewaehlt({ partnerId: "p2" })));
    expect(html).toContain("Tauschanfrage an V Birke senden?");
    expect(html).toContain("Anfrage senden");
    expect(html).not.toContain("Alle im Betrieb");
    expect(html).not.toContain("Jetzt veröffentlichen");
  });
  it("eine nicht zur Wahl stehende Kennung (fremd, Selbst, Ausgetretene) gilt wie keine Auswahl", () => {
    for (const id of ["p1", "p5", "p-fremd"]) {
      const html = renderToStaticMarkup(frage(betrieb(), "p1", gewaehlt({ partnerId: id })));
      expect(html, id).toContain("Jetzt veröffentlichen");
    }
  });
  it("die Wahl setzt partnerId im Zustand des Tagesblatts; die leere Wahl nimmt sie zurück; Kennung 0 bleibt eine Kennung", () => {
    const m = betrieb([], [person(0, "Null"), person(1, "Eins"), person(2, "Zwei")]);
    let neu = null;
    const baum = frage(m, 0, gewaehlt(), { setGewaehlt: (x) => { neu = x; } });
    const wahl = finde(h(TauschFrageTelefon, baum.props).type(baum.props), (k) => k.props && typeof k.props.onChange === "function")[0];
    wahl.props.onChange({ target: { value: "2" } });
    expect(neu).toMatchObject({ datum: TAG, frage: true, partnerId: 2 });
    wahl.props.onChange({ target: { value: "" } });
    expect(neu.partnerId).toBeNull();
    const baum0 = frage(m, 1, gewaehlt(), { setGewaehlt: (x) => { neu = x; } });
    finde(baum0.type(baum0.props), (k) => k.props && typeof k.props.onChange === "function")[0].props.onChange({ target: { value: "0" } });
    expect(neu.partnerId).toBe(0);
  });
  it("Beschäftigte ohne Recht auf Anträge oder außerhalb des Schichtdiensts bekommen keine Auswahl", () => {
    const m = betrieb();
    expect(renderToStaticMarkup(frage(m, "p4", gewaehlt()))).not.toContain("Tauschpartner");
    const mitRat = { ...m, personen: [...m.personen, person("p8", "Rat", "betriebsrat")] };
    expect(renderToStaticMarkup(frage(mitRat, "p8", gewaehlt()))).not.toContain("Tauschpartner");
    expect(renderToStaticMarkup(frage(mitRat, "p1", gewaehlt()))).toContain("Tauschpartner");
  });
});

describe("Senden", () => {
  const akt = () => { const aufrufe = []; return { aufrufe, tauschAusPlan: (d) => aufrufe.push(["gesuch", d]), stelleAntrag: (a) => aufrufe.push(["antrag", a]) }; };
  it("ohne Gegenseite: das offene Gesuch wie bisher (tauschAusPlan)", () => {
    const m = betrieb(); const a = akt();
    for (const leer of [null, undefined, ""]) tauschSenden(a, m, m.personen[0], TAG, leer);
    expect(a.aufrufe).toEqual([["gesuch", TAG], ["gesuch", TAG], ["gesuch", TAG]]);
  });
  it("mit Gegenseite: derselbe Tauschantrag wie am Rechner (stelleAntrag), mit Dienst des Tags", () => {
    const m = betrieb(); const a = akt();
    tauschSenden(a, m, m.personen[0], TAG, "p2");
    expect(a.aufrufe).toEqual([["antrag", { typ: "tausch", von: TAG, bis: TAG, dienstId: "F", partnerId: "p2", text: "", interessenten: [] }]]);
  });
  it("der Knopf der Rückfrage sendet die Auswahl und schließt das Blatt", () => {
    const m = betrieb(); const a = akt(); let zu = "offen";
    const baum = frage(m, "p1", gewaehlt({ partnerId: "p3" }), { akt: a, setGewaehlt: (x) => { zu = x; } });
    const knopf = finde(baum.type(baum.props), (k) => k.props && k.props.className === "th-aktion" && k.props.kind === "primary")[0];
    knopf.props.onClick();
    expect(a.aufrufe).toEqual([["antrag", expect.objectContaining({ partnerId: "p3", typ: "tausch" })]]);
    expect(zu).toBeNull();
  });
  it("Abbrechen verwirft die Auswahl und die Rückfrage", () => {
    const m = betrieb(); let neu = "offen";
    const baum = frage(m, "p1", gewaehlt({ partnerId: "p3" }), { setGewaehlt: (x) => { neu = x; } });
    const abbrechen = finde(baum.type(baum.props), (k) => k.type === "button")[0];
    abbrechen.props.onClick();
    expect(neu).toEqual({ datum: TAG, t: { dienstId: "F" } });
  });
});

describe("Server prüft weiter wie am Rechner", () => {
  const bestand = (m) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
  const SITZ = { a: { rolle: "mitarbeiter", person: "p1", betrieb: 0 } };
  /* Der vom Telefon gebaute Antrag, so wie ihn stelleAntrag in den Bestand legt, über den echten Schreibweg. */
  function sende(gespeichert, partnerId) {
    const m = gespeichert.mandanten[0];
    let antrag = null;
    tauschSenden({ stelleAntrag: (a) => { antrag = a; }, tauschAusPlan: () => {} }, m, m.personen[0], TAG, partnerId);
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(gespeichert, SITZ.a)));
    gelesen.mandanten[0].anfragen.push({ id: "r-tel", personId: "p1", status: "offen", erstellt: "x", antwort: "", ...antrag, partnerAntwort: "offen" });
    return zusammenfuehren(gespeichert, gelesen, SITZ.a);
  }
  it("gültige Gegenseite: Antrag mit Antwort „offen“ und Mitteilung an die Gegenseite", () => {
    const n = sende(bestand(betrieb()), "p2");
    expect(n.verweigert).toBeUndefined();
    expect(n.mandanten[0].anfragen.find((a) => a.id === "r-tel")).toMatchObject({ partnerId: "p2", partnerAntwort: "offen", status: "offen" });
    expect(n.mandanten[0].nachrichten.filter((x) => x.personId === "p2" && x.titel === "Tauschanfrage an dich")).toHaveLength(1);
  });
  it("die eigene Person oder eine Person außerhalb des Betriebs als Gegenseite lehnt der Server ab", () => {
    expect(sende(bestand(betrieb()), "p1").verweigert).toMatch(/andere Person/);
    expect(sende(bestand(betrieb()), "p-fremd").verweigert).toMatch(/nicht zu diesem Betrieb/);
  });
  it("ohne Gegenseite entsteht kein Feld und keine Mitteilung der Anfrage", () => {
    const n = sende(bestand(betrieb()), null);
    expect(n.mandanten[0].anfragen.find((a) => a.id === "r-tel").partnerAntwort).toBeUndefined();
    expect((n.mandanten[0].nachrichten || []).filter((x) => x.titel === "Tauschanfrage an dich")).toHaveLength(0);
  });
});

describe("Mein Plan: eigener Tausch am Tag", () => {
  const zeige = (m, id) => renderToStaticMarkup(h(MPlan, { sitz: sitz(m, id), akt: {}, oeffnen() {}, startTag: TAG, startGenutzt() {} }));
  const anfrage = (zusatz) => ({ id: "r1", personId: "p1", typ: "tausch", status: "offen", partnerId: "p2", partnerAntwort: "offen", interessenten: [],
    von: TAG, bis: TAG, erstellt: "x", text: "", ...zusatz });
  it("Tag ohne Tausch: „Tausch für diesen Tag suchen“", () => {
    expect(zeige(betrieb(), "p1")).toContain("Tausch für diesen Tag suchen");
  });
  it("Anfrage an eine benannte Gegenseite: Stand und „Tauschanfrage zurücknehmen“ — nicht „steht in der Tauschbörse“", () => {
    const html = zeige(betrieb([anfrage({})]), "p1");
    expect(html).toContain("Für diesen Tag hast du V Birke um einen Tausch gebeten. Die Antwort steht noch aus.");
    expect(html).toContain("Tauschanfrage zurücknehmen");
    expect(html).not.toContain("steht dein Tauschgesuch in der Tauschbörse");
  });
  it("offenes Gesuch ohne Gegenseite: Text wie bisher", () => {
    const html = zeige(betrieb([anfrage({ partnerId: null, partnerAntwort: undefined })]), "p1");
    expect(html).toContain("Für diesen Tag steht dein Tauschgesuch in der Tauschbörse.");
    expect(html).toContain("Tauschgesuch zurücknehmen");
  });
  it("Stand nach der Zustimmung und nach der Absage", () => {
    const m = betrieb([anfrage({})]);
    const zu = renderToStaticMarkup(h(TauschStandTelefon, { m, gesuch: anfrage({ partnerAntwort: "zugestimmt" }), akt: {}, fertig() {} }));
    expect(zu).toContain("Sie oder er hat zugestimmt, die Planung entscheidet.");
    const ab = renderToStaticMarkup(h(TauschStandTelefon, { m, gesuch: anfrage({ partnerAntwort: "abgelehnt" }), akt: {}, fertig() {} }));
    expect(ab).toContain("Sie oder er hat abgelehnt.");
  });
  it("Zurücknehmen ruft zieheAntragZurueck und schließt das Blatt", () => {
    const ruf = []; let zu = false;
    const baum = h(TauschStandTelefon, { m: betrieb(), gesuch: anfrage({}), akt: { zieheAntragZurueck: (id) => ruf.push(id) }, fertig: () => { zu = true; } });
    finde(baum.type(baum.props), (k) => k.props && k.props.className === "th-aktion")[0].props.onClick();
    expect(ruf).toEqual(["r1"]);
    expect(zu).toBe(true);
  });
});
