/* ==========================================================================
   W197 Befund B3 (F33-Vorbereitung): Jahresansicht des Betriebsrats ohne Personenbindung war stumm leer.
   Ursache wie B1: jahresansicht.jsx wählte die Anfangseinheit über `sitz.person.bereich`; beim Code ohne Person trägt
   die Sitzungsperson (erste aktive Person der Rolle, nur Planfelder, Positivliste 01734869) keinen Bereich.
   Regel wie F26/W171 (Betreiberentscheidung, keine automatische Erweiterung): Es gilt allein der vom Server bestimmte
   Geltungsbereich (`sichtGeltung`). Eindeutig eingeräumte Einheit: deren Personen, nur diese Einheit wählbar. Sonst ein
   verständlicher Hinweis statt einer stummen Liste. Die Sichtregeln bleiben; es fließen keine zusätzlichen Daten.

   H1 (gleiches Paket): Das Tagesblatt sagte auch dem rein lesenden Betriebsrat, Personen ließen sich ziehen. Der Satz
   steht jetzt nur bei Planungsrecht; ohne steht, dass die Planung Einteilungen ändert.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { Jahresansicht, GELTUNG_UNKLAR_JAHR_TEXT } from "../src/ansichten/jahresansicht.jsx";
import { GELTUNG_UNKLAR_TEXT } from "../src/ansichten/einsatzplan.jsx";
import { Tagesdetail, ZIEHEN_TEXT, NUR_ANSICHT_TEXT } from "../src/ansichten/tagesdetail.jsx";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const akt = new Proxy({}, { get: () => () => {} });
let roh = null;
const grund = () => (roh = roh || demobestand());
function sichtBR(personImCode, einheit) {
  const r = grund();
  const br = r.mandanten[0].personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
  const sicht = bestandFuerAntwort(JSON.parse(JSON.stringify(r)), { rolle: "betriebsrat", person: personImCode ? br.id : null, betrieb: 0,
    ...(einheit === undefined ? {} : { einheit }) });
  const m = sicht.mandanten[0];
  /* Sitzungsperson wie in der Oberfläche: die erste aktive Person der Rolle. */
  return { m, br, sitz: { rolle: "betriebsrat", mandant: m, person: m.personen.find((p) => p.id === br.id) } };
}
const jahr = (sitz) => renderToStaticMarkup(h(Jahresansicht, { sitz, ym: "2026-09", oeffnePerson() {} }));
const einheitVon = (p) => p.zugehoerigkeit[0].einheitId;
const nameIn = (m, eid) => m.personen.find((p) => p.status === "aktiv" && p.zugehoerigkeit && einheitVon(p) === eid);
const label = (m, e) => e.name.replace(m.einheitLabel, "").trim() || e.name;
/* Beschriftungen aller Knöpfe (Einheitenwahl, Form, Zeitwahl). */
const knoepfe = (html) => new Set([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((x) => x[1].trim()));

describe("W197 B3: Jahresansicht des Betriebsrats nach dem Geltungsbereich (F26)", () => {
  it("Gegenprobe: mit personengebundenem Code stehen die Personen der eigenen Einheit da", () => {
    const { m, br, sitz } = sichtBR(true);
    const p = nameIn(m, einheitVon(br));
    expect(jahr(sitz)).toContain(p.nachname);
    expect(jahr(sitz)).not.toContain(GELTUNG_UNKLAR_JAHR_TEXT);
  });

  it("Code ohne Person mit eingeräumter Einheit: deren Personen, nur diese Einheit wählbar", () => {
    const { br } = sichtBR(true);
    const eid = einheitVon(br);
    const { m, sitz } = sichtBR(false, eid);
    expect(m.sichtGeltung).toEqual({ einheit: eid });
    const html = jahr(sitz);
    expect(html).toContain(nameIn(m, eid).nachname);
    expect(html).not.toContain(GELTUNG_UNKLAR_JAHR_TEXT);
    for (const e of m.einheiten.filter((x) => x.id !== eid)) {
      expect(knoepfe(html).has(label(m, e)), e.id).toBe(false);
      const fremd = nameIn(m, e.id);
      if (fremd && !m.personen.some((p) => p.nachname === fremd.nachname && einheitVon(p) === eid)) expect(html, e.id).not.toContain(fremd.nachname);
    }
  });

  it("Code ohne Person ohne eingeräumte Einheit: Hinweis statt stummer Liste, keine Person", () => {
    const { m, sitz } = sichtBR(false);
    expect(m.sichtGeltung).toEqual({ einheit: null });
    const html = jahr(sitz);
    expect(html).toContain(GELTUNG_UNKLAR_JAHR_TEXT);
    expect(html).toContain('role="status"');
    for (const e of m.einheiten) { const p = nameIn(m, e.id); if (p) expect(html, e.id).not.toContain(`${p.vorname} ${p.nachname}`); }
  });

  /* W197 (Opus „ja nach X“, Betreiber F32-Wortlaut): „ALLE“ ist eine betriebsweite Einräumung — alle Einheiten, kein Hinweis. */
  it("„ALLE“: betriebsweit eingeräumt — alle Einheiten wählbar, kein Hinweis", () => {
    const { m, sitz } = sichtBR(false, "ALLE");
    expect(m.sichtGeltung).toEqual({ einheit: "ALLE" });
    const html = jahr(sitz);
    expect(html).not.toContain(GELTUNG_UNKLAR_JAHR_TEXT);
    for (const e of m.einheiten) expect(knoepfe(html).has(label(m, e)), e.id).toBe(true);
  });

  it("derselbe Hinweis wie im Personaleinsatz, nur mit dem Namen der Ansicht", () => {
    expect(GELTUNG_UNKLAR_JAHR_TEXT).toBe(GELTUNG_UNKLAR_TEXT.replace("der Personaleinsatz", "die Jahresansicht"));
    expect(GELTUNG_UNKLAR_JAHR_TEXT).not.toBe(GELTUNG_UNKLAR_TEXT);
  });

  it("Leitung unverändert: ohne sichtGeltung die erste Einheit, alle Einheiten wählbar", () => {
    const m = grund().mandanten[0];
    const lt = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = jahr({ rolle: "leitung", mandant: m, person: lt });
    expect(html).not.toContain(GELTUNG_UNKLAR_JAHR_TEXT);
    for (const e of m.einheiten) expect(knoepfe(html).has(label(m, e)), e.id).toBe(true);
  });
});

describe("W197 H1: Ziehen-Satz im Tagesblatt nur mit Planungsrecht", () => {
  const tag = (sitz) => renderToStaticMarkup(h(Tagesdetail, { sitz, datum: "2026-09-29", onClose() {}, akt }));
  it("Betriebsrat (rein lesend): kein Ziehen-Satz, stattdessen der Hinweis auf die Planung", () => {
    const { sitz } = sichtBR(true);
    const html = tag(sitz);
    expect(html).not.toContain(ZIEHEN_TEXT);
    expect(html).toContain(NUR_ANSICHT_TEXT);
  });
  it("Leitung: Ziehen-Satz wie bisher", () => {
    const m = grund().mandanten[0];
    const lt = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = tag({ rolle: "leitung", mandant: m, person: lt });
    expect(html).toContain(ZIEHEN_TEXT);
    expect(html).not.toContain(NUR_ANSICHT_TEXT);
    expect(ZIEHEN_TEXT).toBe("Personen lassen sich zwischen den Spalten und auf die Reiter oben ziehen — oder wie bisher antippen.");
  });
});
