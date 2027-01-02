/* Bediendurchgang 12.12.: Die Tauschbörse am Telefon nennt Uhrzeit und Tauschfolge; Ausschreibungen mit Meldungen zählen
   für die Vergabe; Dienstarten ohne Uhrzeit zeigen in „Mein Plan“ nie „undefined“. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { OffeneSchichten } from "../src/ansichten/offeneschichten.jsx";
import { wartendeVergaben, meldungsStand } from "../src/lib/offene-schichten.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10);
const person = (id, nachname) => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle: "mitarbeiter",
  qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const da = (id, name, zeiten) => ({ id, name, kurz: id, farbe: "#336699", pause: 30, ...zeiten });
const betrieb = (abweichungen, dienstarten) => ({ id: "b1", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p2", "Birke")],
  dienstarten, abweichungen, einstellungen: {}, erfassung: {}, abwesenheiten: [], zyklus: { tage: [] }, anker: TAG, qualifikationen: [],
  einheiten: [{ id: "e1", name: "E" }], nachrichten: [], freigaben: { [TAG.slice(0, 7)]: { stand: 1, abweichungen } },
  anfragen: [{ id: "r1", personId: "p1", typ: "tausch", status: "offen", partnerId: null, interessenten: [], von: TAG, bis: TAG, erstellt: "x", text: "" }] });
const zeige = (m) => renderToStaticMarkup(h(MAnliegen, { sitz: { mandant: m, person: m.personen[1], rolle: "mitarbeiter" }, akt: {} }));

describe("Tauschbörse am Telefon", () => {
  const arten = [da("F", "Frueh", { start: "06:00", ende: "14:00" }), da("S", "Spaet", { start: "14:00", ende: "22:00" })];
  it("nennt die Uhrzeit und warnt, wenn der eigene Dienst mitgetauscht wird", () => {
    const html = zeige(betrieb({ [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" }, arten));
    expect(html).toContain("sucht Tausch · 06:00–14:00");
    expect(html).toContain("Du hast an diesem Tag bereits Spaet (14:00–22:00) — bei einer Meldung würden die Dienste getauscht.");
  });
  it("derselbe Dienst: keine Meldung anbieten, es gibt nichts zu tauschen (Telefon und Rechner)", () => {
    const m = betrieb({ [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "F" }, arten);
    const rechner = renderToStaticMarkup(h(Tauschboerse, { sitz: { mandant: m, person: m.personen[1], rolle: "mitarbeiter" }, akt: {} }));
    for (const html of [zeige(m), rechner]) {
      expect(html).toContain("es gibt nichts zu tauschen");
      expect(html).not.toContain("Ich übernehme");
    }
  });
  it("ohne eigenen Dienst kein Tauschhinweis", () => {
    expect(zeige(betrieb({ [`p1|${TAG}`]: "F" }, arten))).not.toContain("würden die Dienste getauscht");
  });
  it("Dienstart ohne Uhrzeit: „ohne Uhrzeit“ statt „undefined“", () => {
    const html = zeige(betrieb({ [`p1|${TAG}`]: "F" }, [da("F", "Frueh", {})]));
    expect(html).toContain("sucht Tausch · ohne Uhrzeit");
    expect(html).not.toContain("undefined");
  });
});

describe("Offene Schichten: wartende Vergaben", () => {
  it("zählt nur offene Ausschreibungen ab heute mit Meldung", () => {
    const a = (status, datum, n) => ({ status, datum, bewerbungen: Array.from({ length: n }, () => ({ personId: "p1" })) });
    const m = { ausschreibungen: [a("offen", TAG, 2), a("offen", heute(), 1), a("offen", TAG, 0), a("vergeben", TAG, 1),
      a("offen", addDays(heute(), -1), 1)] };
    expect(wartendeVergaben(m, heute())).toBe(2);
    expect(wartendeVergaben({}, heute())).toBe(0);
  });
});

describe("Offene Schichten: eigene Meldung", () => {
  it("behauptet nie, die einzige Meldung zu sein — fremde Meldungen liefert der Server nicht aus", () => {
    expect(meldungsStand(1)).toBe("Deine Meldung ist eingegangen. Die Planung entscheidet.");
    expect(meldungsStand(3)).toBe("3 haben sich gemeldet. Die Planung entscheidet.");
  });
});

describe("Offene Schichten am Rechner (Beschäftigte)", () => {
  const arten = [da("F", "Frueh", { start: "06:00", ende: "14:00" })];
  const zeigeOffen = (bewerbungen, abweichungen = {}) => {
    const m = { ...betrieb(abweichungen, arten), freigaben: {}, ausschreibungen: [{ id: "a1", datum: TAG, dienstId: "F", status: "offen", hinweis: "", bewerbungen }] };
    return renderToStaticMarkup(h(OffeneSchichten, { sitz: { mandant: m, person: m.personen[1], rolle: "mitarbeiter" }, akt: {}, gehZu: () => {} }));
  };
  it("bietet die Meldung an, zeigt die eigene mit Rücknahme und nennt ein Hindernis", () => {
    expect(zeigeOffen([])).toContain("Ich übernehme das");
    const beworben = zeigeOffen([{ personId: "p2", zeit: "x" }]);
    expect(beworben).toContain("Deine Meldung ist eingegangen");
    expect(beworben).toContain("Zurückziehen");
    expect(beworben).not.toContain("Ich übernehme das");
    expect(zeigeOffen([], { [`p2|${TAG}`]: "F" })).toContain("Bewerbung nicht möglich: an diesem Tag bereits eingeteilt.");
  });
});
