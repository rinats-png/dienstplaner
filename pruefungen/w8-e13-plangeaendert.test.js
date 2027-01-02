// W8, E-13 (Betreiberentscheidung 03.12.2026, deckt P18 I-10): verbindliche und dringende Planänderungsmitteilungen
// (`planGeaendert`) nur von Rollen mit Planfreigaberecht, serverseitig. Andere Rollen verlieren ihre Mitteilung nicht:
// Sie wird zur nicht dringenden Art `planVorlaeufig`, mit festem Titel und Text, damit sie keine unveröffentlichte
// Planung offenlegt. Gleiche Stelle wie planFreigegeben (RB-1): mitteilungenVorfiltern, gerufen in rechte.mjs.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mitteilungenVorfiltern, alsVorlaeufig, ZUSTELLARTEN, VORLAEUFIG_TITEL, VORLAEUFIG_TEXT }
  from "../server/lib/mitteilungen.mjs";
import { bestandFuerRolle, zusammenfuehren, planMitteilungStufe } from "../server/lib/rechte.mjs";
import { hinweis } from "../server/lib/zustellregeln.mjs";
import { ZUSTELLARTEN as CLIENT_ARTEN } from "../src/lib/zustellung.js";

const neu = (extra = {}) => ({ id: "n-1", personId: "a1", art: "planGeaendert", titel: "Dienst am 12.12. geändert",
  text: "Neu: Nacht 22:00–06:00 statt Früh", ziel: "meine", tag: "2026-12-12", ...extra });
const vorfiltern = (n, opt, alt = []) => mitteilungenVorfiltern({ nachrichten: alt }, { nachrichten: [n] }, opt).mandant.nachrichten;

describe("Art planVorlaeufig", () => {
  it("nicht dringend, ohne Mail, mit Push; Server und Oberfläche gleich", () => {
    expect(ZUSTELLARTEN.planVorlaeufig).toEqual({ mail: true, push: true, dringend: false });   // Review W10 M-4: kein Verlust ohne PWA
    expect(CLIENT_ARTEN.planVorlaeufig).toMatchObject({ mail: true, push: true, dringend: false });
    expect(CLIENT_ARTEN.planVorlaeufig.titel).toMatch(/vorläufig/i);
    expect(ZUSTELLARTEN.planGeaendert.dringend).toBe(true);
  });
  it("die Benachrichtigung nach außen ist neutral und nennt „vorläufig“", () => {
    expect(hinweis({ art: "planVorlaeufig" }).titel).toMatch(/vorläufig/i);
  });
  it("alsVorlaeufig: fester Titel und Text, Person, Ziel und Tag bleiben, keine Plandetails", () => {
    const v = alsVorlaeufig(neu());
    expect(v).toMatchObject({ id: "n-1", personId: "a1", art: "planVorlaeufig", ziel: "meine", tag: "2026-12-12",
      titel: VORLAEUFIG_TITEL, text: VORLAEUFIG_TEXT });
    expect(JSON.stringify(v)).not.toMatch(/Nacht|22:00|12\.12\./);
    expect(VORLAEUFIG_TITEL).toMatch(/vorläufig/i);
    expect(VORLAEUFIG_TITEL).toBe("Dienstplan geändert (vorläufig)");
    expect(VORLAEUFIG_TEXT).toBe("Die Schichtverantwortung hat deinen Dienst geändert. Die Änderung gilt bereits; die Planung bestätigt sie noch.");
  });
});

describe("mitteilungenVorfiltern: neue planGeaendert", () => {
  it("mit Planfreigaberecht: unverändert verbindlich", () => {
    const [n] = vorfiltern(neu(), { planGeaendertVerbindlich: true });
    expect(n.art).toBe("planGeaendert");
    expect(n.text).toBe(neu().text);
  });
  it("ohne Planfreigaberecht: nicht verworfen, sondern vorläufig (kein Verlust)", () => {
    const liste = vorfiltern(neu(), { planGeaendertVerbindlich: false });
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ art: "planVorlaeufig", personId: "a1", titel: VORLAEUFIG_TITEL });
  });
  it("ohne Angabe: vorläufig (fail-closed)", () => {
    expect(vorfiltern(neu())[0].art).toBe("planVorlaeufig");
  });
  it("ein vom Client gesetztes dringend wird nicht übernommen", () => {
    expect(vorfiltern(neu({ dringend: true }), {})[0].dringend).not.toBe(true);
  });
  it("planFreigegeben bleibt wie bisher (RB-1)", () => {
    expect(vorfiltern(neu({ art: "planFreigegeben" }), { planGeaendertVerbindlich: false })).toEqual([]);
  });
});

describe("mitteilungenVorfiltern: bestehende Mitteilungen umgehen die Schranke nicht", () => {
  const altInfo = { id: "n-1", personId: "a1", art: "info", titel: "x", gelesen: false };
  it("Art einer gespeicherten Mitteilung nachträglich auf planGeaendert: vorläufig", () => {
    const [n] = vorfiltern(neu(), { planGeaendertVerbindlich: false }, [altInfo]);
    expect(n.art).toBe("planVorlaeufig");
    expect(n.titel).toBe(VORLAEUFIG_TITEL);
  });
  it("Art nachträglich auf planFreigegeben ohne Recht: bleibt bei der gespeicherten Art", () => {
    const [n] = vorfiltern(neu({ art: "planFreigegeben" }), { planGeaendertVerbindlich: false }, [altInfo]);
    expect(n.art).toBe("info");
  });
  it("Text einer vorläufigen Mitteilung nachträglich mit Plandetails: bleibt fest", () => {
    const alt = alsVorlaeufig(neu());
    const [n] = vorfiltern({ ...alt, text: "Nacht 22:00" }, { planGeaendertVerbindlich: false }, [alt]);
    expect(n.text).toBe(VORLAEUFIG_TEXT);
  });
});

const M = { personen: [] };
describe("planMitteilungStufe(m, sitzung, kontext): die eine Quelle für Server-Erzeuger (W7: plan-sofort, plan-veroeffentlichen)", () => {
  it("Planfreigaberecht → verbindlich, sonst bekannte Rolle → vorläufig, sonst null", () => {
    expect(planMitteilungStufe(M, { rolle: "leitung" })).toBe("verbindlich");
    expect(planMitteilungStufe(M, { rolle: "planer" })).toBe("verbindlich");
    expect(planMitteilungStufe(M, { rolle: "subplaner" })).toBe("vorlaeufig");
    expect(planMitteilungStufe(M, { rolle: "mitarbeiter" })).toBe("vorlaeufig");
    /* Altrolle „kunde“: Vollschreibrecht ohne plan.publish → vorläufig (Folge von RB-1/RB-3, Koordinator 03.12.2026). */
    expect(planMitteilungStufe(M, { rolle: "kunde" })).toBe("vorlaeufig");
    expect(planMitteilungStufe(M, { rolle: "gibtsnicht" })).toBe(null);
    expect(planMitteilungStufe(M, undefined)).toBe(null);
  });
  it("rechte.mjs übergibt die Schranke an derselben Stelle wie planFreigegeben", () => {
    const q = readFileSync("server/lib/rechte.mjs", "utf8");
    expect(q).toMatch(/mitteilungenVorfiltern\(ort\.betrieb, geschickt, \{[^}]*planFreigegebenErlaubt: darfPlanFreigeben\(rolle\)[^}]*planGeaendertVerbindlich: darfPlanFreigeben\(rolle\)/);
  });
});

describe("über PUT /api/bestand (zusammenfuehren)", () => {
  const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: id, rolle, bereich: einheit, status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], qualifikationen: [] });
  const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
    id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh" }],
    personen: [person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1"),
      person("p1", "planer", "ALLE")],
    abweichungen: {}, nachrichten: [] }] });
  function schreibe(sitz, n = neu()) {
    const g = bestand();
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, sitz)));
    gelesen.mandanten[0].nachrichten.unshift(n);
    const e = zusammenfuehren(g, gelesen, sitz);
    expect(e && !e.verweigert, e && e.verweigert).toBe(true);
    return e.mandanten[0].nachrichten.find((n) => n.id === "n-1");
  }
  it("Schichtverantwortung: gespeichert als vorläufig, ohne Plandetails", () => {
    const n = schreibe({ rolle: "subplaner", person: "s1", betrieb: 0 });
    expect(n).toMatchObject({ art: "planVorlaeufig", personId: "a1", titel: VORLAEUFIG_TITEL, text: VORLAEUFIG_TEXT });
  });
  it("Planung: gespeichert als verbindliche planGeaendert", () => {
    const n = schreibe({ rolle: "planer", person: "p1", betrieb: 0 });
    expect(n).toMatchObject({ art: "planGeaendert", text: neu().text });
  });
  /* W10: Auf dem klassischen Weg legen Tausch (assistenz.js) und Vergabe (ausschreibung.js) planGeaendert im Client an,
     bestätigt bzw. vergeben von der Schichtverantwortung. Herabgestuft, nicht verworfen — sonst erführe die betroffene
     Person nichts. (Beschäftigte legen schon vorher keine Mitteilungen für andere an; das bleibt.) */
  for (const [fall, titel, text] of [
    ["Tausch (assistenz.js Z. 66)", "Tausch am 12.12. bestätigt", "Du übernimmst den Dienst von V a2."],
    ["Vergabe (ausschreibung.js Z. 87)", "Schicht am 12.12. vergeben", "Du hast den Dienst Früh am 12.12. bekommen."],
  ]) {
    it(`Schichtverantwortung, ${fall}: Mitteilung bleibt, als vorläufig, nicht dringend, mit Mail und Push`, () => {
      const n = schreibe({ rolle: "subplaner", person: "s1", betrieb: 0 }, neu({ titel, text, dringend: true }));
      expect(n).toMatchObject({ art: "planVorlaeufig", personId: "a1", titel: VORLAEUFIG_TITEL, text: VORLAEUFIG_TEXT });
      expect(n.dringend).not.toBe(true);
      expect(ZUSTELLARTEN[n.art]).toMatchObject({ mail: true, push: true, dringend: false });
    });
  }
});

/* W10: Die Schranke trifft nur, was der Client anlegt — nie die Mitteilungen des Servers (n-pub-…, Veröffentlichung
   und Sofortweg; quelle gesetzt). */
describe("Server-Mitteilungen bleiben unberührt", () => {
  const pub = { id: "n-pub-2026-12-3-a1", personId: "a1", art: "planGeaendert", titel: "Dienstplan geändert",
    text: "Version 3", ziel: "meine", dringend: true, gelesen: false,
    quelle: { art: "sofortaenderung", ym: "2026-12", version: 3, von: "s1" } };
  it("gespeicherte n-pub-Mitteilung: bleibt verbindlich, auch wenn eine Rolle ohne Freigaberecht speichert", () => {
    const [n] = vorfiltern({ ...pub, gelesen: true }, { planGeaendertVerbindlich: false }, [pub]);
    expect(n).toEqual({ ...pub, gelesen: true });
  });
  it("eine neue n-pub-Kennung aus dem Client wird wie bisher verworfen (reserviert), nicht herabgestuft", () => {
    const { quelle: _q, ...ohneQuelle } = pub;
    expect(vorfiltern(ohneQuelle, { planGeaendertVerbindlich: false })).toEqual([]);
  });
});
