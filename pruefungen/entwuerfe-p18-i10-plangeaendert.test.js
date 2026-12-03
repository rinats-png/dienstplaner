/* P18 I-10 (Betreiberentscheidung E-13, 2026-12-03): Im aktivierten Betrieb (Schalter und Marke) legt eine verbindliche,
   dringende Planänderungsmitteilung (`planGeaendert`) nur an, wer den Plan freigeben darf (`darfPlanFreigeben`) — wie
   `planFreigegeben` (RB-1). Alle anderen Rollen nur vorläufig, wie die Schichtverantwortung eine Krankmeldung vorläufig
   bestätigt: die Mitteilung bleibt erhalten (kein Verlust), ist aber als vorläufig gekennzeichnet, nicht dringend und
   geht ohne Mail. Ohne Aktivierung bleibt alles wie bisher (dunkel). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { mitteilungenVorfiltern, zustellvorgabe, dringendeArt, ZUSTELLARTEN } from "../server/lib/mitteilungen.mjs";
import { gewuenscht } from "../server/lib/versand.mjs";

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (aktiv) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("a1"), person("s1", "subplaner"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: {}, freigaben: {}, planstaende: {},
  einstellungen: aktiv ? { entwurfsmodell: { aktiv: true } } : {},
  abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [] });
const SITZ = {
  leitung: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  planer: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  subplaner: { rolle: "subplaner", person: "s1", betrieb: 0, mandantId: "m1" },
};
const MELDUNG = { id: "n-dienst-77", personId: "a1", art: "planGeaendert", titel: "Dienst geändert", text: "Am 10. Früh statt Spät." };

/** Schreibt die Mitteilung als `rolle` und liefert die gespeicherte (oder undefined). */
function schreibe(rolle, { aktiv = true, an = true, meldung = MELDUNG } = {}) {
  const alt = { version: 9, stand: 1, mandanten: [betrieb(aktiv)] };
  const neu = JSON.parse(JSON.stringify(alt));
  neu.mandanten[0].nachrichten = [{ ...meldung }];
  /* an === "ohne": keine Option, es gilt der Schalter des Servers (ENTWURFSMODELL_AN, heute aus). */
  const e = an === "ohne" ? zusammenfuehren(alt, neu, SITZ[rolle]) : zusammenfuehren(alt, neu, SITZ[rolle], { entwurfsmodellAn: an });
  expect(e && !e.verweigert, `${rolle}: ${e && e.verweigert}`).toBe(true);
  return (e.mandanten[0].nachrichten || []).find((n) => n.id === meldung.id);
}

describe("I-10: planGeaendert im aktivierten Betrieb", () => {
  it("Leitung und Planung (darfPlanFreigeben): verbindlich wie bisher, ohne Vorläufig-Kennzeichen", () => {
    for (const r of ["leitung", "planer"]) {
      const n = schreibe(r);
      expect(n, r).toBeTruthy();
      expect(n.vorlaeufig, r).toBeUndefined();
      expect(n.titel, r).toBe("Dienst geändert");
      expect(dringendeArt(n), r).toBe(true);
    }
  });

  it("Schichtverantwortung: nur vorläufig — gespeichert, gekennzeichnet, nicht dringend, ohne Mail", () => {
    const n = schreibe("subplaner");
    expect(n).toBeTruthy();
    expect(n.vorlaeufig).toBe(true);
    expect(n.art).toBe("planGeaendert");
    expect(n.titel).toBe("Vorläufig: Dienst geändert");
    expect(n.text).toBe(MELDUNG.text);
    expect(dringendeArt(n)).toBe(false);
    expect(zustellvorgabe(n)).toEqual({ mail: false, push: true, dringend: false });
  });

  it("der Vorläufig-Titel bleibt in der Titelgrenze", () => {
    const lang = "x".repeat(120);
    const n = schreibe("subplaner", { meldung: { ...MELDUNG, titel: lang } });
    expect(n.titel.length).toBe(120);
    expect(n.titel.startsWith("Vorläufig: xxx")).toBe(true);
  });

  it("dunkel: ohne Schalter oder ohne Marke bleibt die Mitteilung der Schichtverantwortung unverändert", () => {
    for (const o of [{ an: false }, { aktiv: false }, { an: "true" }, { an: "ohne" }]) {
      const n = schreibe("subplaner", o);
      expect(n, JSON.stringify(o)).toBeTruthy();
      expect(n.vorlaeufig, JSON.stringify(o)).toBeUndefined();
      expect(n.titel, JSON.stringify(o)).toBe("Dienst geändert");
      expect(dringendeArt(n)).toBe(true);
    }
  });

  it("andere Arten der Schichtverantwortung bleiben unberührt", () => {
    const n = schreibe("subplaner", { meldung: { ...MELDUNG, id: "n-hinweis-3", art: "aushang", titel: "Aushang" } });
    expect(n.vorlaeufig).toBeUndefined();
    expect(n.titel).toBe("Aushang");
  });

  it("das Kennzeichen setzt nur der Server: mitgeschickt wird es verworfen, gespeichert bleibt es erhalten", () => {
    const gefaelscht = mitteilungenVorfiltern({ nachrichten: [] },
      { nachrichten: [{ ...MELDUNG, art: "einspringen", vorlaeufig: true }] }, {}).mandant.nachrichten[0];
    expect(gefaelscht.vorlaeufig).toBeUndefined();
    const gespeichert = { ...MELDUNG, titel: "Vorläufig: Dienst geändert", vorlaeufig: true };
    const zurueck = { ...gespeichert, gelesen: true };
    delete zurueck.vorlaeufig;
    const n = mitteilungenVorfiltern({ nachrichten: [gespeichert] }, { nachrichten: [zurueck] }, {}).mandant.nachrichten[0];
    expect(n.vorlaeufig).toBe(true);
    expect(n.gelesen).toBe(true);
  });

  it("Vorfilter fail-closed: ohne Angabe keine Herabstufung; mit Angabe nur planGeaendert", () => {
    const ohne = mitteilungenVorfiltern({ nachrichten: [] }, { nachrichten: [{ ...MELDUNG }] }, {}).mandant.nachrichten[0];
    expect(ohne.vorlaeufig).toBeUndefined();
    const mit = mitteilungenVorfiltern({ nachrichten: [] }, { nachrichten: [{ ...MELDUNG }] },
      { planGeaendertVorlaeufig: true }).mandant.nachrichten[0];
    expect(mit.vorlaeufig).toBe(true);
  });
});

describe("I-10: Zustellung einer vorläufigen Planänderung", () => {
  const p = { id: "a1", zustellung: { planGeaendert: { mail: true, push: true } } };
  it("keine Mail, auch wenn die Person Mail für die Art gewählt hat; Push wie gewählt", () => {
    expect(gewuenscht(p, "planGeaendert", { art: "planGeaendert", vorlaeufig: true })).toEqual({ mail: false, push: true });
    expect(gewuenscht(p, "planGeaendert", { art: "planGeaendert" })).toEqual({ mail: true, push: true });
    expect(gewuenscht(p, "planGeaendert")).toEqual({ mail: true, push: true });
    expect(gewuenscht({ id: "a1", zustellung: { planGeaendert: { push: false } } }, "planGeaendert",
      { art: "planGeaendert", vorlaeufig: true })).toEqual({ mail: false, push: false });
  });
  it("zustellvorgabe und dringendeArt: Vorgaben der Art, das Kennzeichen wirkt nur bei planGeaendert", () => {
    expect(zustellvorgabe({ art: "planGeaendert" })).toEqual(ZUSTELLARTEN.planGeaendert);
    expect(zustellvorgabe({ art: "einspringen", vorlaeufig: true })).toEqual(ZUSTELLARTEN.einspringen);
    expect(zustellvorgabe({ art: "unbekannt" })).toBeUndefined();
    expect(zustellvorgabe(null)).toBeUndefined();
    expect(dringendeArt({ art: "einspringen", vorlaeufig: true })).toBe(true);
    expect(dringendeArt({ art: "aushang" })).toBe(false);
    expect(dringendeArt({ art: "planGeaendert", vorlaeufig: "ja" })).toBe(true);
  });
  it("der Versand liest die Dringlichkeit nur noch über dringendeArt", () => {
    const quelle = readFileSync(new URL("../server/lib/versand.mjs", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/ZUSTELLARTEN\[n\.art\]/);
    expect((quelle.match(/dringendeArt\(n\)/g) || []).length).toBe(3);
    expect(quelle).toMatch(/gewuenscht\(p, n\.art, n\)/);
  });
});
