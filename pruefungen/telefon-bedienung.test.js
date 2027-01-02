/* ==========================================================================
   Telefonansicht, Befunde der Anwenderabnahme (2026-12-08): eigene offene Anträge auf „Heute“, Tauschgesuch mit
   Rückfrage und Zurücknehmen, antippbarer nächster Dienst, Sprungziele, Pause und Einsatzort. Klickwege im Browser:
   e2e/telefon-bedienung.spec.mjs.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";
import { pauseText, dauerText } from "../src/komponenten/telefon-heute.jsx";
import { PlanWoche } from "../src/komponenten/uebersichten-3.jsx";
import { planWoche, wocheAb } from "../src/komponenten/uebersichten-daten.js";

const HEUTE = "2026-11-04", MORGEN = "2026-11-05";
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
let A, M;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
  M = await import("../src/ansichten/mobil.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function betrieb() {
  const m = A.leererMandant("Telefon-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "mitarbeiter", "subplaner"].map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.freigaben = { "2026-11": { stand: 1 } };
  m.abweichungen = { [`mitarbeiter|${MORGEN}`]: "F" };
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, pause: 45, ort: "Haus Nord" } : d));
  return m;
}
const antrag = (id, personId, typ, status = "offen", von = MORGEN) => ({ id, personId, typ, status, von, bis: von,
  art: typ === "tausch" ? undefined : "urlaub", partnerId: null, interessenten: [], text: "", erstellt: "2026-11-01", antwort: "" });
function sitzFuer(m, rolle = "mitarbeiter") {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const akt = new Proxy({}, { get: () => () => {} });
const html = (K, s) => renderToStaticMarkup(h(K, { sitz: s, akt, setTab: () => {}, oeffnen: () => {} }));
const text = (t) => t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Befund 2: eigene offene Anträge auf „Heute“", () => {
  const kachel = (anfragen) => text(html(M.MHeute, sitzFuer({ ...betrieb(), anfragen })));
  it("eigener Urlaubsantrag und eigenes Gesuch zählen; „Keine offenen Anfragen“ steht dann nicht da", () => {
    const t = kachel([antrag("a1", "mitarbeiter", "abwesenheit")]);
    expect(t).toContain("1 eigener Antrag offen");
    expect(t).not.toContain("Keine offenen Anfragen");
    expect(kachel([antrag("a1", "mitarbeiter", "abwesenheit"), antrag("a2", "mitarbeiter", "tausch")])).toContain("2 eigene Anträge offen");
  });
  it("Gesuche anderer stehen zusätzlich da; entschiedene und Einsatzanfragen zählen nicht", () => {
    const t = kachel([antrag("a1", "mitarbeiter", "abwesenheit"), antrag("a2", "leitung", "tausch")]);
    expect(t).toContain("1 eigener Antrag offen");
    expect(t).toContain("1 Kollegin oder Kollege sucht Tausch");
    expect(kachel([antrag("a1", "mitarbeiter", "abwesenheit", "genehmigt"), antrag("a3", "mitarbeiter", "einsatz")])).toContain("Keine offenen Anfragen");
  });
});

describe("Befund 3: Tauschgesuch", () => {
  const aktion = (anfragen) => {
    const k = { mUpd: vi.fn(), melde: vi.fn(), sitz: { person: { id: "p1" }, mandant: { anfragen } } };
    aktionenBegleitung(k).tauschAusPlan(MORGEN);
    return k;
  };
  it("kein zweites Gesuch für denselben Tag", () => {
    expect(aktion([antrag("a1", "p1", "tausch")]).mUpd).not.toHaveBeenCalled();
    expect(aktion([antrag("a1", "p1", "tausch", "abgelehnt"), antrag("a2", "p2", "tausch")]).mUpd).toHaveBeenCalledTimes(1);
  });
  it("der Knopf im Tagesblatt veröffentlicht nicht selbst, sondern fragt mit Angabe der Sichtbarkeit nach", () => {
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toMatch(/onClick=\{\(\) => setGewaehlt\(\{ \.\.\.gewaehlt, frage: true \}\)\}>\s*Tausch für diesen Tag suchen/);
    /* Seit der Wahl einer Gegenseite am Telefon steht die Rückfrage samt Aufruf im Baustein TauschFrageTelefon (tauschboerse.jsx):
       mobil.jsx ruft die Veröffentlichung nicht selbst auf, der Baustein genau einmal. */
    const baustein = lies("src/ansichten/tauschboerse.jsx");
    expect(q.split("akt.tauschAusPlan(")).toHaveLength(1);
    expect(baustein.split("akt.tauschAusPlan(")).toHaveLength(2);
    expect(q).toContain("<TauschFrageTelefon ");
    expect(baustein).toMatch(/Alle im Betrieb, auch\s+aus anderen Bereichen, sowie Planung und Leitung sehen deinen Namen und diesen Tag/);
  });
  it("„Anliegen“: Zurücknehmen nur am eigenen offenen Gesuch, auch wenn es hinter acht anderen Anträgen läge", () => {
    const alte = Array.from({ length: 9 }, (_, i) => ({ ...antrag(`g${i}`, "mitarbeiter", "abwesenheit", "genehmigt"), erstellt: "2026-11-03" }));
    const t = html(M.MAnliegen, sitzFuer({ ...betrieb(), anfragen: [...alte, antrag("t1", "mitarbeiter", "tausch")] }));
    expect(t.match(/aria-label="Zurücknehmen: Tauschgesuch [^"]+"/g)).toHaveLength(1);
    const ohne = html(M.MAnliegen, sitzFuer({ ...betrieb(), anfragen: [antrag("t1", "mitarbeiter", "tausch", "genehmigt"),
      antrag("a1", "mitarbeiter", "abwesenheit"), antrag("t2", "leitung", "tausch")] }));
    expect(ohne).not.toContain("Zurücknehmen: Tauschgesuch");
  });
  it("Server: das eigene Gesuch lässt sich zurücknehmen, ein fremdes nicht (Beschäftigte und Schichtverantwortung)", () => {
    for (const rolle of ["mitarbeiter", "subplaner"]) {
      const m = { ...betrieb(), anfragen: [antrag("eigen", rolle, "tausch"), antrag("fremd", "leitung", "tausch")] };
      const bestand = personenAngleichen(migriere({ version: 5, stand: 1, mandanten: [m] }).bestand);
      const sitzung = { rolle, person: rolle, betrieb: 0 };
      const ohne = (id) => {
        const gelesen = structuredClone(bestandFuerRolle(bestand, sitzung));
        gelesen.mandanten[0].anfragen = gelesen.mandanten[0].anfragen.filter((a) => a.id !== id);
        return zusammenfuehren(bestand, gelesen, sitzung);
      };
      const ids = (e) => e.mandanten[0].anfragen.map((a) => a.id);
      expect(ids(ohne("eigen")), rolle).toEqual(["fremd"]);
      /* Fremdes weglassen: Beschäftigte still übergangen, Schichtverantwortung abgewiesen — es bleibt in beiden Fällen. */
      const f = ohne("fremd");
      if (rolle === "subplaner") expect(f.verweigert).toBe("Fremde Anträge lassen sich nicht löschen.");
      else expect(ids(f).sort()).toEqual(["eigen", "fremd"]);
    }
  });
});

describe("Befund 4: Sprungziele auf „Heute“", () => {
  it("„Nächster Dienst“ ist ein Knopf in der dunklen Karte", () => {
    const t = html(M.MHeute, sitzFuer(betrieb()));
    expect(t).toMatch(/<section class="th-held" aria-label="Nächster Dienst"><button type="button" class="th-heldknopf">/);
    expect(t).toContain("Tag im Plan öffnen");
  });
  it("Quelltext: Zeiten, Mitteilungen und Nachweise öffnen ihr Blatt; der Ring führt zum Stundenkonto", () => {
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain('{ zeiten: "zeiten", post: "post", nachweis: "nachweise" }[a.art]');
    expect(q).toContain('zeigeKonto={() => zeige({ tab: "anliegen", konto: true })}');
    expect(lies("src/komponenten/telefon-heute.jsx")).toContain('className="th-k mitte" onClick={zeigeKonto}>');
    expect(html(M.MAnliegen, sitzFuer(betrieb()))).toMatch(/<section tabindex="-1" aria-label="Mein Stundenkonto"/);
  });
});

describe("Befund 6b: Mitteilungsknopf nur mit eingerichtetem Schlüssel", () => {
  it("Quelltext: Einschalten hängt am Schlüssel des Servers, Ausschalten bleibt möglich", () => {
    const q = lies("src/ansichten/mobil.jsx");
    /* PUSH-1 (2026-12-11): zusätzlich nicht anbieten, wenn der Server neue Anmeldungen sperrt (pushAnmeldung === false). */
    expect(q).toContain("setPushBereit(!!(w && w.vapid) && !(w && w.pushAnmeldung === false))");
    expect(q).toContain("{SP.pushMoeglich() && (SP.pushAktiv() || pushBereit) && (");
  });
});

describe("Befunde 7 und 5: Pause und Einsatzort", () => {
  it("Pause wird genannt, ohne Pause nichts", () => {
    expect(dauerText({ start: "07:00", ende: "19:00", pause: 45 })).toBe("11,3 h · 45 min Pause");
    expect(dauerText({ start: "08:00", ende: "12:00", pause: 0 })).toBe("4,0 h");
    expect(pauseText({})).toBe("");
    expect(text(html(M.MHeute, sitzFuer(betrieb())))).toContain("45 min Pause");
  });
  it("Wochenansicht zeigt den an der Dienstart gepflegten Ort", () => {
    const s = sitzFuer(betrieb());
    const t = renderToStaticMarkup(h(PlanWoche, { m: s.mandant, woche: planWoche(s.mandant, s.person, wocheAb(HEUTE)),
      heuteD: HEUTE, blaettern: () => {}, waehle: () => {}, fest: () => false }));
    expect(t).toContain("· Haus Nord");
  });
});
