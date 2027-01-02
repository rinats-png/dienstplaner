/* ==========================================================================
   TAUSCH MIT BENANNTER GEGENSEITE — Oberfläche (Tauschbörse, Anliegen am Telefon, Anträge der Planung)

   Die gewählte Gegenseite sieht die Anfrage mit „Zustimmen“ und „Ablehnen“; die Planung kann erst nach der Zustimmung
   genehmigen; der Antragsteller sieht den Stand. Die Wirkung auf dem Server steht in tausch-gegenseite.test.js.

   Aufruf: npx vitest run pruefungen/tausch-gegenseite-oberflaeche.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { anfragenAnMich, gegenseiteStand } from "../src/lib/tauschgesuche.js";
import { genehmigungVeraltet } from "../src/lib/veraltet.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10);
const person = (id, nachname, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle,
  qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const da = (id, name, zeiten) => ({ id, name, kurz: id, farbe: "#336699", pause: 30, ...zeiten });
const arten = [da("F", "Frueh", { start: "06:00", ende: "14:00" }), da("S", "Spaet", { start: "14:00", ende: "22:00" })];
const betrieb = (anfrage) => ({ id: "b1", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("p3", "Cedern"), person("p9", "Planer", "planer")],
  dienstarten: arten, abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" }, einstellungen: {}, erfassung: {}, abwesenheiten: [],
  zyklus: { tage: [] }, anker: TAG, qualifikationen: [], einheiten: [{ id: "e1", name: "E" }], nachrichten: [],
  freigaben: { [TAG.slice(0, 7)]: { stand: 1, abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" } } },
  anfragen: [{ id: "r1", personId: "p1", typ: "tausch", status: "offen", partnerId: "p2", partnerAntwort: "offen", interessenten: [],
    von: TAG, bis: TAG, erstellt: "x", text: "Arzttermin", ...anfrage }] });
const sitz = (m, id, rolle = "mitarbeiter") => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle });
const zeige = (K, m, id, rolle) => renderToStaticMarkup(h(K, { sitz: sitz(m, id, rolle), akt: {}, gehZu: () => {} }));

describe("Hilfen", () => {
  it("anfragenAnMich: nur offene Anfragen an diese Person ohne Antwort und ohne vergangenen Tag", () => {
    const a = (x) => ({ id: "x", typ: "tausch", status: "offen", partnerId: "p2", von: TAG, partnerAntwort: "offen", ...x });
    expect(anfragenAnMich([a({})], "p2", heute())).toHaveLength(1);
    expect(anfragenAnMich([a({ partnerAntwort: undefined })], "p2", heute())).toHaveLength(1);
    expect(anfragenAnMich([a({})], "p3", heute())).toHaveLength(0);
    expect(anfragenAnMich([a({ partnerAntwort: "zugestimmt" })], "p2", heute())).toHaveLength(0);
    expect(anfragenAnMich([a({ partnerAntwort: "abgelehnt" })], "p2", heute())).toHaveLength(0);
    expect(anfragenAnMich([a({ status: "genehmigt" })], "p2", heute())).toHaveLength(0);
    expect(anfragenAnMich([a({ von: addDays(heute(), -1) })], "p2", heute())).toHaveLength(0);
    expect(anfragenAnMich([a({ partnerId: null })], "p2", heute())).toHaveLength(0);
  });
  it("gegenseiteStand: Sätze für Antragsteller und Gegenseite, ohne Feld nichts", () => {
    const a = { typ: "tausch", partnerId: "p2", status: "offen", partnerAntwort: "offen" };
    expect(gegenseiteStand(a, "Birke")).toBe("wartet auf Zustimmung von Birke");
    expect(gegenseiteStand({ ...a, partnerAntwort: "zugestimmt" }, "Birke")).toBe("Birke hat zugestimmt — die Planung entscheidet");
    expect(gegenseiteStand({ ...a, partnerAntwort: "abgelehnt", status: "abgelehnt" }, "Birke")).toBe("Birke hat abgelehnt");
    expect(gegenseiteStand(a, "Birke", true)).toBe("deine Antwort steht aus");
    expect(gegenseiteStand({ ...a, partnerAntwort: undefined }, "Birke")).toBeNull();
    expect(gegenseiteStand({ ...a, partnerId: null }, "Birke")).toBeNull();
  });
  it("genehmigungVeraltet: ohne Zustimmung der Gegenseite keine Genehmigung, mit Zustimmung geht es weiter", () => {
    const m = betrieb({});
    const [a] = m.anfragen;
    expect(genehmigungVeraltet(m, a)).toMatch(/noch nicht zugestimmt/);
    expect(genehmigungVeraltet(m, { ...a, partnerAntwort: "abgelehnt" })).toMatch(/abgelehnt/);
    expect(genehmigungVeraltet(m, { ...a, partnerAntwort: "zugestimmt" })).toBeNull();
  });
});

describe("Tauschbörse (Rechner)", () => {
  it("die Gegenseite sieht die Anfrage mit Dienstfolge und beiden Knöpfen", () => {
    const html = zeige(Tauschboerse, betrieb({}), "p2");
    expect(html).toContain("Tauschanfragen an dich, 1 offen");
    expect(html).toContain("bittet dich um einen Tausch");
    expect(html).toContain("Du übernimmst Frueh (06:00–14:00) und gibst Spaet (14:00–22:00) ab.");
    expect(html).toContain("Zustimmen");
    expect(html).toContain("Ablehnen");
    expect(html).toContain("Arzttermin");
    expect(html).toContain("deine Antwort steht aus");
  });
  it("eine dritte Person sieht die Anfrage nicht", () => {
    const html = zeige(Tauschboerse, betrieb({}), "p3");
    expect(html).not.toContain("Tauschanfragen an dich");
    expect(html).not.toContain("Zustimmen");
  });
  it("der Antragsteller sieht den Stand, aber keine Knöpfe zum Antworten", () => {
    const html = zeige(Tauschboerse, betrieb({}), "p1");
    expect(html).toContain("wartet auf Zustimmung von Birke");
    expect(html).not.toContain("Zustimmen");
    const ja = zeige(Tauschboerse, betrieb({ partnerAntwort: "zugestimmt" }), "p1");
    expect(ja).toContain("Birke hat zugestimmt — die Planung entscheidet");
  });
  it("nach der Antwort verschwindet die Karte, der Stand bleibt unter den Tauschvorgängen", () => {
    const html = zeige(Tauschboerse, betrieb({ partnerAntwort: "zugestimmt" }), "p2");
    expect(html).not.toContain("Tauschanfragen an dich");
    expect(html).toContain("du hast zugestimmt");
  });
});

describe("Anliegen (Telefon)", () => {
  it("die Gegenseite findet die Anfrage unter Anliegen; sonst steht dort nichts davon", () => {
    expect(zeige(MAnliegen, betrieb({}), "p2")).toContain("Tauschanfragen an dich");
    expect(zeige(MAnliegen, betrieb({}), "p2")).toContain("Zustimmen");
    expect(zeige(MAnliegen, betrieb({}), "p3")).not.toContain("Tauschanfragen an dich");
  });
  it("der Antragsteller sieht den Stand an seinem Antrag", () => {
    expect(zeige(MAnliegen, betrieb({}), "p1")).toContain("wartet auf Zustimmung von Birke");
  });
});

describe("Anträge der Planung", () => {
  it("Genehmigen ist gesperrt, solange die Gegenseite nicht zugestimmt hat; der Stand steht am Antrag", () => {
    const html = zeige(AntraegeGeteilt, betrieb({}), "p9", "planer");
    expect(html).toContain("wartet auf Zustimmung von Birke");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
    expect(html).toContain("Ablehnen");
  });
  it("nach der Zustimmung ist Genehmigen frei", () => {
    const html = zeige(AntraegeGeteilt, betrieb({ partnerAntwort: "zugestimmt" }), "p9", "planer");
    expect(html).toContain("Birke hat zugestimmt");
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
  });
});
