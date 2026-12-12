/* ==========================================================================
   Geteilter Dienst: der zweite Abschnitt in allen Texten mit Planzeiten (12.12.2026)

   Mitteilungen, Tagestexte, Hinweise, Entwurfstexte und Antwortlisten nannten beim geteilten Dienst nur
   `start–ende`. Teil 1 ruft die echten Funktionen auf, Teil 2 hält für die Ansichten am Quelltext fest, dass
   hinter jeder Planzeit der Zusatz steht. Ohne zweiten Abschnitt bleibt jede Ausgabe wie bisher.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { demobestand, briefingText, tagesaufgaben } from "../src/lib/fachlogik.js";
import { anfrageText, folgenPruefen } from "../src/lib/planhilfen.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { aktionenAusschreibung } from "../src/app/aktionen/ausschreibung.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { AusfallVorschlag } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { betrieb as kiBetrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const HEUTE = "2026-12-09";   // Mittwoch
const MORGEN = "2026-12-10";
const GET = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, farbe: "#2C6B63", ort: "Station",
  faktor: 1, form: "geteilt", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const EIN = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, farbe: "#2C6B63", ort: "Station", faktor: 1 };
const BEIDE = "06:00–10:00 · 15:00–19:00";

function betrieb(da = GET, tag = HEUTE) {
  const m = structuredClone(demobestand().mandanten[0]);
  const p = m.personen.find((x) => x.imSchichtdienst !== false);
  m.dienstarten = [...m.dienstarten, da];
  m.abwesenheiten = [];
  m.abweichungen = { ...(m.abweichungen || {}), [`${p.id}|${tag}`]: da.id };
  return { m, p };
}
/** Führt eine Aktion gegen den Bestand aus und gibt die neu entstandenen Mitteilungstexte zurück. */
function mitteilungen(fabrik, da, aufruf) {
  const { m, p } = betrieb(da, "2026-12-01");
  /* Mit wirkendem Modul „Geteilte Dienste“: sonst trägt jede Person einen Hinweis und erhält keine Ausschreibung. */
  m.pakete = [...(m.pakete || []), "klinik"];
  m.einstellungen = { ...m.einstellungen, branchenmodule: { geteilterdienst: { an: true } } };
  /* Rund um den Zieltag hat niemand Dienst — sonst hätte die Ausschreibung keine Empfänger. */
  for (const x of m.personen) for (let t = 3; t <= 17; t++) m.abweichungen[`${x.id}|2026-12-${String(t).padStart(2, "0")}`] = "-";
  const vorher = new Set((m.nachrichten || []).map((n) => n.id));
  let neu = m;
  const k = { mUpd: (fn) => { neu = fn(neu); }, melde: () => {}, wer: () => "Leitung", ref: { current: null },
    sitz: { mandant: m, person: m.personen.find((x) => x.rolle === "leitung") || p, rolle: "leitung" } };
  aufruf(fabrik(k), p, neu, (x) => { neu = x; });
  return (neu.nachrichten || []).filter((n) => !vorher.has(n.id)).map((n) => n.text);
}
const AKTIONEN = {
  "als Ersatz eingeteilt": [aktionenPlan, (a, p) => a.setzeEinsprung(p.id, MORGEN, "GZ")],
  "offene Schicht ausgeschrieben": [aktionenAusschreibung, (a) => a.schreibeAus(MORGEN, "GZ", "")],
  "Einsatzanfrage": [aktionenAssistenz, (a, p) => a.einsatzanfrage(MORGEN, "GZ", [p.id])],
};

beforeEach(() => { vi.useFakeTimers({ now: new Date(`${HEUTE}T03:00:00.000Z`), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
afterEach(() => { vi.useRealTimers(); });

describe("Mitteilungen nennen beide Abschnitte", () => {
  for (const [name, [fabrik, aufruf]] of Object.entries(AKTIONEN)) {
    it(name, () => {
      const mit = mitteilungen(fabrik, GET, aufruf);
      expect(mit.length).toBeGreaterThan(0);
      for (const t of mit) expect(t).toContain(BEIDE);
      const ohne = mitteilungen(fabrik, EIN, aufruf);
      expect(ohne.length).toBeGreaterThan(0);
      for (const t of ohne) { expect(t).toContain("06:00–10:00"); expect(t).not.toContain("15:00"); }
    });
  }
  it("Zuschlag einer offenen Schicht", () => {
    for (const [da, soll] of [[GET, `Geteilt · ${BEIDE} — du bist eingeteilt.`], [EIN, "Geteilt · 06:00–10:00 — du bist eingeteilt."]]) {
      const { m, p } = betrieb(da, "2026-12-01");
      m.ausschreibungen = [{ id: "as1", datum: MORGEN, dienstId: "GZ", status: "offen", bewerbungen: [{ personId: p.id }] }];
      let neu = m;
      aktionenAusschreibung({ mUpd: (fn) => { neu = fn(neu); }, melde: () => {}, wer: () => "Leitung", ref: { current: null },
        sitz: { mandant: m, person: p, rolle: "leitung" } }).vergibSchicht("as1", p.id);
      expect((neu.nachrichten || []).map((n) => n.text)).toContain(soll);
    }
  });
});

describe("Tagestexte und Hinweise", () => {
  const sitz = ({ m, p }) => ({ mandant: m, person: p, rolle: "mitarbeiter" });
  it("Briefing und „Heute“", () => {
    expect(briefingText(sitz(betrieb()))).toContain(`Dein Dienst: Geteilt, ${BEIDE} Uhr`);
    expect(tagesaufgaben(sitz(betrieb())).map((a) => a.text)).toContain(`${BEIDE} · noch nicht eingestempelt`);
    expect(briefingText(sitz(betrieb(EIN)))).toContain("Dein Dienst: Geteilt, 06:00–10:00 Uhr");
    expect(tagesaufgaben(sitz(betrieb(EIN))).map((a) => a.text)).toContain("06:00–10:00 · noch nicht eingestempelt");
  });
  it("vorformulierte Dienstanfrage", () => {
    expect(anfrageText(betrieb().m, MORGEN, "GZ", 1).split("\n")).toContain("Geteilt, 06:00 bis 10:00 · 15:00 bis 19:00 Uhr");
    expect(anfrageText(betrieb(EIN).m, MORGEN, "GZ", 1).split("\n")).toContain("Geteilt, 06:00 bis 10:00 Uhr");
  });
  it("Ruhezeithinweis zum Nachbardienst", () => {
    for (const [da, soll] of [[GET, `Geteilt (${BEIDE}) — Ruhezeit`], [EIN, "Geteilt (06:00–10:00) — Ruhezeit"]]) {
      const { m, p } = betrieb(da);
      const texte = folgenPruefen(m, p, MORGEN, m.dienstarten[0].id).hinweise.map((x) => x.text);
      expect(texte.join("\n")).toContain(soll);
    }
  });
});

describe("Entwurfstexte und Antwortlisten (dieselbe Dienstzeit stand schon darin)", () => {
  const AN = { prozess: () => "an", laufzeit: () => "an" };
  const KI_HEUTE = "2026-11-02";
  const daten = (geteilt) => {
    const b = kiBetrieb();
    if (geteilt) b.dienstarten = b.dienstarten.map((d) => (d.id === "F" ? { ...d, start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } } : d));
    return b;
  };
  const entwurf = (geteilt, extra = {}) => nachrichtenEntwurf({ sitzung: S.leitung, heute: KI_HEUTE, ladeBestand: async () => bestand(daten(geteilt)),
    schalter: AN, funktionenFreigegeben: ["F5"], anfrage: { vorlage: "schichtwechsel", datum: "2026-11-04", dienstart: "F", einheit: "e1", ...extra } });
  it("Nachrichten-Werkstatt: deutsch und in anderer Sprache", async () => {
    expect((await entwurf(true)).entwurf.text).toContain("(06:00 bis 10:00 · 15:00 bis 19:00 Uhr)");
    expect((await entwurf(false)).entwurf.text).toContain("(06:00 bis 14:00 Uhr)");
    const en = (await entwurf(true, { sprache: "en" })).entwurf.text;
    expect(en).toContain("15:00"); expect(en).toContain("19:00");
    expect((await entwurf(false, { sprache: "en" })).entwurf.text).not.toContain("·"); // kollision-ok: kurzes Zeitfragment, bewusst im ganzen Text ausgeschlossen
  });
  it("Fragen an Daten: zweiter Abschnitt nur beim geteilten Dienst", async () => {
    const lauf = (geteilt) => frageAnDaten({ sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026?", heute: KI_HEUTE,
      ladeBestand: async () => bestand(daten(geteilt)), schalter: AN, funktionenFreigegeben: ["F6"], ausgeschlossenAm: () => new Set() });
    const zeile = async (g) => (await lauf(g)).antwort.dienste.find((d) => d.dienstId === "F");
    expect(await zeile(true)).toMatchObject({ beginn: "06:00", ende: "10:00", zweiter: { beginn: "15:00", ende: "19:00" } });
    expect(await zeile(false)).not.toHaveProperty("zweiter");
  });
  it("Ausfallvorschlag: Überschrift und Tauschkette", () => {
    const dienst = { id: "F", kurz: "F", beginn: "06:00", ende: "10:00" };
    const z = { ...dienst, zweiter: { beginn: "15:00", ende: "19:00" } };
    const bild = (d) => renderToStaticMarkup(h(AusfallVorschlag, { rolle: "leitung", ergebnis: { ergebnisse: [{ datum: HEUTE, name: "X", status: "ok",
      dienst: d, direkt: [], nahe: [], wege: [{ schritte: [{ name: "A", uebernimmt: d }] }] }] } }));
    expect(bild(z).split(BEIDE).length - 1).toBe(2);
    expect(bild(dienst)).not.toContain("15:00");
  });
});

describe("Ansichten: hinter jeder Planzeit steht der Zusatz", () => {
  const DATEIEN = ["app/aktionen/plan.js", "app/aktionen/ausschreibung.js", "app/aktionen/assistenz.js", "lib/planhilfen.js", "lib/fachlogik.js",
    "komponenten/startkacheln.jsx", "komponenten/uebersichten.jsx", "komponenten/uebersichten-3.jsx", "ui/leisten.jsx",
    "ansichten/assistent2.jsx", "ansichten/dienstarten.jsx", "ansichten/ersatzliste.jsx", "ansichten/lagebild.jsx", "ansichten/meineschichten.jsx",
    "ansichten/mobil.jsx", "ansichten/offeneschichten.jsx", "ansichten/schnellbesetzung.jsx", "ansichten/tagesdetail.jsx",
    "ansichten/tauschboerse.jsx", "ansichten/warndialog.jsx", "ansichten/wochenliste.jsx", "ansichten/zeitachse.jsx"];
  /* Dienstart-Variablen: `…da`, `d`, `other` — Ist-Zeiten, Stempel und Sondereinsätze (e, st, s, v …) sind nicht gemeint. */
  const PLANZEIT = /\{((?:[\w]+\.)?(?:da|[a-z]+Da)|d|other)\.start\}\s?(?:–|bis)\s?\$?\{\1\.ende\}/g;
  for (const datei of DATEIEN) {
    it(datei, () => {
      const q = readFileSync(new URL(`../src/${datei}`, import.meta.url), "utf8");
      const ohne = [...q.matchAll(PLANZEIT)].filter((x) => !/^\$?\{zweiterZeiten\(/.test(q.slice(x.index + x[0].length)))
        .map((x) => q.slice(0, x.index).split("\n").length);
      expect(ohne).toEqual([]);
    });
  }
});
