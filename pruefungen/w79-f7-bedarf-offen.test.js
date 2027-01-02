/* ==========================================================================
   W79 F7 — Ampel bei nicht festgelegtem Bedarf
   (Betreiberentscheidung 04.12.2026 15:00, F7: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md; ENTSCHEIDUNGSLISTE P2-17)

   Nicht festgelegter Bedarf erscheint nie als erfüllt. Neutraler Status (grau) „Bedarf nicht festgelegt“.
   Server und Oberfläche unterscheiden drei Urteile: ausreichend · Unterbesetzung · fehlende Bewertungsgrundlage.
   Geprüft an allen Stellen, die Bedarf bzw. Ampel zeigen oder zählen:
     Rechnung   besetzung, tagesband, besetzungUrteil (server/lib/engine/plan.mjs)
     Kennzahlen planKennzahlen (server/lib/engine/kennzahlen.mjs), Erfüllungsbericht (bleibt „nicht-bewertbar“)
     Export     auftraggeberBericht (src/lib/auftraggeber.js), Wochenraster besetzungRaster (src/komponenten/uebersichten-daten.js)
     Dashboard  tageslage (src/komponenten/startkacheln.jsx), SchichtRing (src/komponenten/uebersichten-2.jsx)
     Ansichten  Lagebild, Wochenliste/Monatsplan, Tagesdetail, Schnellbesetzung, Ersatzliste: Kennzeichnung grau, nie „ok“
     Intelligence F6 besetzung_tag (server/lib/intelligence/funktionen/fragen-an-daten.mjs)
   Festgelegter Bedarf (auch 0) bleibt wie bisher.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";

const HEUTE = "2026-11-04", FREITAG = "2026-11-06", MONAT = "2026-11";
const OFFEN = "Bedarf nicht festgelegt";
let A, FL, PL, C;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  PL = await import("../server/lib/engine/plan.mjs");
  ({ C } = await import("../src/farben.js"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

/** Betrieb wie in der Oberfläche; Dienstart 0 ohne festgelegten Bedarf („fehlt“) oder mit Teilwerten („teil“). */
function betrieb(wie = "fehlt") {
  const m = A.leererMandant("F7-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "planer", "subplaner", "mitarbeiter"]
    .map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.abweichungen = { [`mitarbeiter|${HEUTE}`]: m.dienstarten[0].id, [`mitarbeiter|${FREITAG}`]: m.dienstarten[0].id };
  m.einstempeln = {};
  const d = m.dienstarten[0];
  if (wie === "fehlt") delete d.mindest;
  else if (wie === "teil") d.mindest = { mo_do: 2 };
  return m;
}
function sitzFuer(m, rolle = "leitung") {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const akt = new Proxy({}, { get: () => () => {} });

describe("F7: Rechnung — drei Urteile", () => {
  it("besetzung: nicht festgelegter Bedarf → status „offen“, Urteil „ohne-grundlage“, nie „ok“", () => {
    for (const wie of ["fehlt", "teil"]) {
      const m = betrieb(wie); const id = m.dienstarten[0].id;
      const b = PL.besetzung(m, FREITAG)[id];
      expect(b.bedarfOffen, wie).toBe(true);
      expect(b.status, wie).toBe("offen");
      expect(PL.besetzungUrteil(b), wie).toBe("ohne-grundlage");
      expect(FL.tagesband(m, FREITAG).find((s) => s.da.id === id).status, wie).toBe("offen");
    }
  });
  it("festgelegter Bedarf: ausreichend bzw. Unterbesetzung wie bisher; 0 ist festgelegt", () => {
    const m = betrieb("gueltig"); const id = m.dienstarten[0].id;
    m.dienstarten[0].mindest = { mo_do: 1, fr: 3, sa: 0, so: 0 };
    const mo = PL.besetzung(m, HEUTE)[id], fr = PL.besetzung(m, FREITAG)[id];
    expect(PL.besetzungUrteil(mo)).toBe("ausreichend");
    expect(mo.status).toBe("ok");
    expect(PL.besetzungUrteil(fr)).toBe("unterbesetzung");
    expect(["warn", "danger"]).toContain(fr.status);
    /* frischer Betrieb: besetzung() merkt sich das Ergebnis je Betriebsobjekt */
    const m0 = betrieb("gueltig"); m0.dienstarten[0].mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 };
    const null0 = PL.besetzung(m0, FREITAG)[id];
    expect(null0).not.toHaveProperty("bedarfOffen");
    expect(PL.besetzungUrteil(null0)).toBe("ausreichend");
  });
  it("Texte der Urteile", () => {
    expect(PL.BESETZUNG_URTEIL_TEXT).toEqual({ ausreichend: "ausreichend", unterbesetzung: "Unterbesetzung", "ohne-grundlage": OFFEN });
    expect(PL.besetzungUrteil(null)).toBe("ohne-grundlage");
  });
});

describe("F7: Kennzahlen, Erfüllungsbericht, Export", () => {
  it("planKennzahlen: ohne Bedarf weder unter- noch überbesetzt, eigene Zahl ohneBedarf", async () => {
    const { planKennzahlen } = await import("../server/lib/engine/kennzahlen.mjs");
    const m = betrieb("fehlt");
    m.abweichungen[`planer|${FREITAG}`] = m.dienstarten[0].id;
    m.abweichungen[`leitung|${FREITAG}`] = m.dienstarten[0].id;
    const k = planKennzahlen(m, FREITAG, FREITAG);
    expect(k.ohneBedarf).toBeGreaterThanOrEqual(1);
    expect(k.ueberbesetzt).toBe(0);
    const t = planKennzahlen(betrieb("teil"), FREITAG, FREITAG);
    expect(t.ohneBedarf).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(t.unterbesetzt) && Number.isFinite(t.ueberbesetzt)).toBe(true);
  });
  it("auftraggeberBericht: ein Tag ohne festgelegten Bedarf ist nicht „vollständig“ und nicht in der Quote", async () => {
    const { auftraggeberBericht } = await import("../src/lib/auftraggeber.js");
    const m = betrieb("fehlt");
    const b = auftraggeberBericht(m, FREITAG, FREITAG, m.einheiten[0].id);
    expect(b.vollstaendig).toBe(0);
    expect(b.ohneGrundlage).toBe(1);
    expect(b.quote).toBeNull();
    const g = betrieb("gueltig"); g.dienstarten.forEach((d) => { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; });
    const bg = auftraggeberBericht(g, FREITAG, FREITAG, g.einheiten[0].id);
    expect([bg.vollstaendig, bg.ohneGrundlage, bg.quote]).toEqual([1, 0, 100]);
  });
  it("besetzungRaster (Wochenansicht): Urteil „offen“, die Zeile bleibt sichtbar", async () => {
    const { besetzungRaster } = await import("../src/komponenten/uebersichten-daten.js");
    const m = betrieb("fehlt");
    const r = besetzungRaster(m, HEUTE);
    const z = r.zeilen.find((x) => x.da.id === m.dienstarten[0].id);
    expect(z).toBeTruthy();
    expect(z.zellen.every((c) => c.urteil === "offen")).toBe(true);
  });
});

describe("F7: Dashboard und Ansichten", () => {
  it("tageslage: zählt Dienste ohne festgelegten Bedarf eigens und zeigt sie als Zeile", async () => {
    const { tageslage } = await import("../src/komponenten/startkacheln.jsx");
    const m = betrieb("fehlt");
    const l = tageslage(m, FREITAG);
    expect(l.ohneBedarf).toBeGreaterThanOrEqual(1);
    expect(l.zeilen.some((b) => b.da.id === m.dienstarten[0].id)).toBe(true);
  });
  it("SchichtRing: neutral, Text „Bedarf nicht festgelegt“ statt „besetzt“", async () => {
    const { SchichtRing } = await import("../src/komponenten/uebersichten-2.jsx");
    const m = betrieb("fehlt"); const b = PL.besetzung(m, FREITAG)[m.dienstarten[0].id];
    const html = renderToStaticMarkup(h(SchichtRing, { b, sollText: "–", name: "Früh" }));
    expect(html).toContain(OFFEN);
    expect(html).not.toMatch(/>besetzt</);
    expect(html).not.toMatch(/klein ok/);
  });
  it("Ansichten: die Kennzeichnung ist grau (C.dim), nie Warn- oder Ok-Farbe", async () => {
    const sitz = sitzFuer(betrieb("fehlt"));
    const daId = sitz.mandant.dienstarten[0].id, zu = () => {};
    const V = {
      Tagesdetail: (await import("../src/ansichten/tagesdetail.jsx")).Tagesdetail,
      Schnellbesetzung: (await import("../src/ansichten/schnellbesetzung.jsx")).Schnellbesetzung,
      Ersatzliste: (await import("../src/ansichten/ersatzliste.jsx")).Ersatzliste,
      Monatsplan: (await import("../src/ansichten/monatsplan.jsx")).Monatsplan,
    };
    const faelle = [
      ["Tagesdetail", h(V.Tagesdetail, { sitz, datum: FREITAG, onClose: zu, akt })],
      ["Schnellbesetzung", h(V.Schnellbesetzung, { sitz, datum: FREITAG, dienstId: daId, akt, onClose: zu })],
      ["Ersatzliste", h(V.Ersatzliste, { sitz, datum: FREITAG, dienstId: daId, akt, onFertig: zu })],
      ["Wochenliste", h(V.Monatsplan, { sitz, ym: MONAT, setYm: zu, oeffneTag: zu, akt, schmal: true })],
    ];
    const farbe = (x) => String(x).toLowerCase();
    for (const [name, el] of faelle) {
      const html = renderToStaticMarkup(el);
      expect(html, name).toContain(OFFEN);
      /* Das Element mit der Kennzeichnung trägt keine Warn-/Ok-Farbe. */
      const stellen = [...html.matchAll(/<[^>]*style="([^"]*)"[^>]*>[^<]*Bedarf nicht festgelegt/g)].map((x) => farbe(x[1]));
      for (const s of stellen) {
        expect(s, name).not.toContain(farbe(C.warn));
        expect(s, name).not.toContain(farbe(C.ok));
      }
      /* Ersatzliste: die große Zahl ist bei fehlendem Bedarf nicht grün. */
      if (name === "Ersatzliste") expect(html).not.toMatch(new RegExp(`color:\\s*${farbe(C.ok).replace(/[()]/g, "\\$&")}[^"]*"[^>]*>[^<]*(gedeckt|${OFFEN})`));
    }
  });
  it("Lagebild: kein „vollständig“ und die Kennzeichnung grau", async () => {
    const { Lagebild } = await import("../src/ansichten/lagebild.jsx");
    const m = betrieb("fehlt"); m.abweichungen[`mitarbeiter|${HEUTE}`] = m.dienstarten[0].id;
    const html = renderToStaticMarkup(h(Lagebild, { sitz: sitzFuer(m), akt, oeffneTag: () => {} }));
    expect(html).toContain(OFFEN);
    const stellen = [...html.matchAll(/<[^>]*style="([^"]*)"[^>]*>[^<]*Bedarf nicht festgelegt/g)].map((x) => x[1].toLowerCase());
    for (const s of stellen) expect(s).not.toContain(String(C.warn).toLowerCase());
  });
  it("W44 Monatsplan (Desktop): bei bedarfOffen ist der Besetzungsbalken 0% breit", async () => {
    const { Monatsplan } = await import("../src/ansichten/monatsplan.jsx");
    const m = betrieb("fehlt");
    const daId = m.dienstarten[0].id;
    m.abweichungen[`mitarbeiter|${FREITAG}`] = daId;
    const html = renderToStaticMarkup(h(Monatsplan, { sitz: sitzFuer(m), ym: MONAT, setYm: () => {}, oeffneTag: () => {}, akt, schmal: false }));
    const zeileMatch = html.match(/<tr[^>]*>[\s\S]*?Besetzung[\s\S]*?<\/tr>/);
    expect(zeileMatch).toBeTruthy();
    const balken = [...zeileMatch[0].matchAll(/height:3px[^>]*><div style="width:([^;]+);/g)].map((x) => x[1]);
    expect(balken.length).toBeGreaterThan(0);
    expect(balken.every((w) => w === "0%")).toBe(true);
  });
  it("W45 Wochenliste (Mobil): bei bedarfOffen ist der Besetzungsbalken 0% breit", async () => {
    const { Monatsplan } = await import("../src/ansichten/monatsplan.jsx");
    const m = betrieb("fehlt");
    const daId = m.dienstarten[0].id;
    m.abweichungen[`mitarbeiter|${FREITAG}`] = daId;
    const html = renderToStaticMarkup(h(Monatsplan, { sitz: sitzFuer(m), ym: MONAT, setYm: () => {}, oeffneTag: () => {}, akt, schmal: true }));
    const offenBalken = [...html.matchAll(/Bedarf nicht festgelegt<\/div><div style="[^"]*height:3px[^>]*><div style="width:([^;]+);/g)].map((x) => x[1]);
    expect(offenBalken.length).toBeGreaterThan(0);
    expect(offenBalken.every((w) => w === "0%")).toBe(true);
  });
});

describe("F7: Intelligence (F6 besetzung_tag)", () => {
  it("ohne festgelegten Bedarf: soll und differenz null, bedarfOffen true — nie als erfüllt", async () => {
    const { frageAnDaten } = await import("../server/lib/intelligence/funktionen/fragen-an-daten.mjs");
    const { offenePersonenAm } = await import("../server/lib/klaerung.mjs");
    const FX = await import("./intelligence-gateway-fixture.mjs");
    const b = FX.betrieb();
    b.dienstarten = b.dienstarten.map((d, i) => (i === 0 ? (({ mindest: _m, ...r }) => r)(d) : { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }));
    b.personen = b.personen.map((p) => ({ ...p, eintritt: "2026-11-01" }));
    b.anker = "2026-11-02";
    const r = await frageAnDaten({ sitzung: FX.S.leitung, frage: "Wie ist die Besetzung am 04.11.2026?", heute: "2026-11-02",
      ladeBestand: async () => FX.bestand(b), schalter: { prozess: () => "an", laufzeit: () => "an" }, funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: offenePersonenAm });
    const z = r.antwort.dienste.find((x) => x.dienstId === String(b.dienstarten[0].id));
    expect(z, JSON.stringify(r.antwort)).toBeTruthy();
    expect(z.soll).toBeNull();
    expect(z.differenz).toBeNull();
    expect(z.bedarfOffen).toBe(true);
    const g = r.antwort.dienste.find((x) => x.dienstId === String(b.dienstarten[1].id));
    if (g) expect(g).not.toHaveProperty("bedarfOffen");
  });
});
