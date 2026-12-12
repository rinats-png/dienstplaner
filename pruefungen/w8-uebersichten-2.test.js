/* ==========================================================================
   W8 DESIGNUMSETZUNG, ZWEITER AUFTRAG — Ansichten nach der Designreferenz (design/referenz/ansichten)

     01 Ablauf (Schrittkacheln, „Jetzt dran“)
     06 Lagebild (Ring je Dienst)                    10 Jahresansicht (Karten mit Säulen)
     40 Datenmitnahme (Kacheln, „Alles auf einmal“)  41 Datenschutz (Fristkacheln, Löschlauf-Ring)
     46 Telefon „Mehr“ (Karten mit Symbol)

   Geprüft: die Zahlen folgen aus der bestehenden Fachlogik (ABLAUF.fertig, besetzung, istStunden, personTag,
   urlaubskonto, vollExport, loeschVorschau); ohne Ist-Daten steht „–“; die Handlungen sind dieselben Aufrufe wie
   bisher (gehZu, akt.exportAlles/exportTabelle, setzeAufbewahrung, oeffnen); die Ansichten binden die Bausteine ein.
   Uhr: fest auf 2026-11-04 (vi.useFakeTimers). Kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, D, U2, ABL;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  D = await import("../src/komponenten/uebersichten-daten.js");
  U2 = await import("../src/komponenten/uebersichten-2.jsx");
  ABL = await import("../src/ansichten/ablauf.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });

describe("01 Ablauf", () => {
  it("Stand: erste offene Station ist „jetzt dran“, davor erledigt, danach offen", () => {
    const st = [{ id: "a", ok: true }, { id: "b", ok: false }, { id: "c", ok: true }, { id: "d", ok: false }];
    const r = D.ablaufStand(st);
    expect(r.erledigt).toBe(2);
    expect(r.jetzt).toBe(1);
    expect(r.schritte.map((s) => s.zustand)).toEqual(["erledigt", "jetzt", "erledigt", "danach"]);
    expect(D.ablaufStand(st.map((s) => ({ ...s, ok: true }))).jetzt).toBe(-1);
  });

  it("Kacheln je Station aus ABLAUF; „Jetzt dran“ mit Knopf nur für die eigene Station", () => {
    const m = lindenhof();
    const sitz = sitzVon(m, "leitung");
    const stationen = ABL.ABLAUF.map((s) => ({ ...s, ok: s.fertig(m), mein: ABL.meineStation(sitz, s) }));
    const el = (st) => h(U2.AblaufUebersicht, { stationen: st, m, gehZu() {}, rolleText: (r) => ABL.ROLLE_KURZ[r] });
    const t = text(el(stationen));
    for (const s of ABL.ABLAUF) expect(t).toContain(s.titel);
    expect(t).toContain("Schritt 6");
    const offen = stationen.map((s, i) => ({ ...s, ok: i < 2 }));
    expect(text(el(offen))).toContain(`Jetzt dran: ${ABL.ABLAUF[2].titel}`);
    expect(text(el(offen.map((s) => ({ ...s, mein: true }))))).toContain("Jetzt erledigen");
    expect(text(el(offen.map((s) => ({ ...s, mein: false }))))).not.toContain("Jetzt erledigen");
    expect(text(el(stationen.map((s) => ({ ...s, ok: true }))))).toContain("Alle Schritte erledigt");
    expect(lies("src/ansichten/ablauf.jsx")).toContain("<AblaufUebersicht");
  });
});

describe("06 Lagebild", () => {
  it("Lagebild: Anteil der Besetzung; ohne festen Bedarf voll, sobald jemand da ist", () => {
    expect(D.besetzungAnteil({ anzahl: 3, soll: 4 })).toBe(0.75);
    expect(D.besetzungAnteil({ anzahl: 6, soll: 4 })).toBe(1);
    expect(D.besetzungAnteil({ anzahl: 0, soll: 0 })).toBe(0);
    expect(D.besetzungAnteil({ anzahl: 2, soll: 0, bedarfOffen: true })).toBe(1);
    const m = lindenhof();
    const bes = F.besetzung(m, HEUTE);
    const d = m.dienstarten[0], b = bes[d.id];
    const html = renderToStaticMarkup(h(U2.SchichtRing, { b, sollText: F.sollAnzeige(b), name: d.name }));
    expect(html).toContain(`${d.name}: ${b.anzahl} von ${F.sollAnzeige(b)} besetzt`);
    expect(lies("src/ansichten/lagebild.jsx")).toContain("<SchichtRing b={b} sollText={sollAnzeige(b)}");
  });
});

describe("10 Jahresansicht", () => {
  it("Säulen je Monat: Stunden aus istStunden, Urlaub aus personTag, geplant nach dem laufenden Monat", () => {
    const m = lindenhof();
    const p = F.aktive(m, HEUTE)[0];
    const s = D.jahresSaeulen(m, p, 2026, "2026-11");
    expect(s).toHaveLength(12);
    expect(s[0].stunden).toBe(F.istStunden(m, p, "2026-01").gesamt);
    expect(s.map((x) => x.geplant)).toEqual([...Array(11).fill(false), true]);
    const mitUrlaub = s.findIndex((x) => x.urlaub);
    if (mitUrlaub >= 0) {
      const tage = new Date(2026, mitUrlaub + 1, 0).getDate();
      const urlaubTage = Array.from({ length: tage }, (_, i) =>
        F.personTag(m, p, `${s[mitUrlaub].ym}-${String(i + 1).padStart(2, "0")}`)).filter((t) => t.abwesenheit && t.abwesenheit.art === "urlaub");
      expect(urlaubTage.length).toBeGreaterThan(0);
    }
  });

  it("Karten: Name, Urlaub aus urlaubskonto, Säulen mit Beschriftung; Verdrahtung mit Umschalter", () => {
    const m = lindenhof();
    const leute = F.aktive(m, HEUTE).slice(0, 3);
    const html = renderToStaticMarkup(h(U2.JahresKarten, { m, leute, jahr: 2026, ymHeute: "2026-11", oeffnePerson() {} }));
    for (const p of leute) {
      expect(html).toContain(`Stunden je Monat 2026, ${p.vorname} ${p.nachname}`);
      const u = F.urlaubskonto(m, p, 2026);
      if (u.anspruch !== null) expect(html).toContain(`Urlaub ${u.genommen}/${u.anspruch}`);
    }
    /* Nur Elemente zählen: React 19 gibt den Inhalt von <style> unmaskiert aus, dort steht auch der Selektor [role="button"]. */
    expect(html.replace(/<style>[\s\S]*?<\/style>/g, "").match(/role="button"/g)).toHaveLength(leute.length);
    const q = lies("src/ansichten/jahresansicht.jsx");
    expect(q).toContain("<JahresKarten");
    expect(q).toContain('{ id: "abweichung", label: "Abweichung" }');
  });
});

describe("40 Datenmitnahme und 41 Datenschutz", () => {
  it("Datenmitnahme: Summe aller Zeilen, eine Kachel je Tabelle, dieselben Aufrufe", () => {
    const m = lindenhof();
    const tabellen = F.vollExport(m);
    const aufrufe = [];
    const a = { exportAlles: () => aufrufe.push("alle"), exportTabelle: (k) => aufrufe.push(k) };
    const t = text(h(U2.DatenKacheln, { tabellen, namen: { personen: "Personalstamm" }, akt: a }));
    const summe = Object.values(tabellen).reduce((x, y) => x + y.length, 0);
    expect(t).toContain("Alles auf einmal");
    expect(t).toContain(`${summe.toLocaleString("de-DE")} Zeilen`);
    expect(t).toContain("Personalstamm");
    expect((t.match(/CSV/g) || []).length).toBeGreaterThanOrEqual(Object.keys(tabellen).length);
    expect(lies("src/ansichten/datenmitnahme.jsx")).toContain("<DatenKacheln tabellen={tabellen} namen={namen} akt={akt} />");
  });

  it("Datenschutz: Fristen als Kacheln mit Feld, Löschlauf als Ring (fällig aus loeschVorschau)", async () => {
    const m = lindenhof();
    const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
    const ganz = text(h(Datenschutz, { sitz: sitzVon(m, "leitung"), akt }));
    expect((ganz.match(/Frist ändern/g) || []).length).toBe(3);
    expect(ganz).toContain("fällig");
    const t = text(h(U2.LoeschlaufRing, { gesamt: 0, zuletzt: null }));
    expect(t).toContain("0 fällig");
    expect(t).toContain("noch nie ausgeführt");
    expect(text(h(U2.LoeschlaufRing, { gesamt: 14, zuletzt: "02.11.2026" }))).toContain("14 Einträge über der Frist");
    const k = text(h(U2.FristKachel, { label: "Plandaten", wert: 24, hint: "§ 16 ArbZG" }, "Feld"));
    expect(k).toContain("Plandaten 24 Monate Feld § 16 ArbZG");
    const q = lies("src/ansichten/datenschutz.jsx");
    expect(q).toContain("<FristReihe>");
    expect(q).toContain("<LoeschlaufRing gesamt={v.gesamt}");
    expect(q).toContain("akt.setzeAufbewahrung(schluessel, Number(e.target.value))");
  });
});

describe("46 Telefon „Mehr“", () => {
  it("jeder Eintrag eine Karte mit Symbol; leere Einträge (ohne Recht/Runde) entfallen", () => {
    const ziele = [];
    const html = renderToStaticMarkup(h(U2.MehrListe, { eintraege: [
      { key: "a", icon: "notruf", ton: "rot", titel: "Hilfe anfordern", unten: "Notruf", onClick: () => ziele.push("a") },
      false, null,
      { key: "b", icon: "stern", titel: "Wunschdienste", rechts: 2, onClick: () => ziele.push("b") }] }));
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain("Hilfe anfordern");
    expect(html).toContain(">2<");
  });

  it("MMehr rendert die Karten mit denselben Zielen; Kopf und Reiterleiste unberührt", async () => {
    const { MMehr } = await import("../src/ansichten/mobil.jsx");
    const m = lindenhof();
    const p = m.personen.find((x) => x.rolle === "mitarbeiter") || m.personen[0];
    const t = text(h(MMehr, { sitz: { rolle: "kunde", mandant: m, person: p }, akt, oeffnen() {}, aufRechner() {} }));
    for (const w of ["Hilfe anfordern", "Offene Schichten", "Wunschdienste", "Meine Nachweise", "Schwarzes Brett",
      "Benachrichtigungen", "Mitteilungen", "Verfügbarkeit", "Kalender abonnieren", "Abmelden"]) expect(t).toContain(w);
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain("<MehrListe eintraege=");
    /* Kopfleiste „CENTRIC“ hat W3 im Rahmen-Auftrag entfernt (Referenz 43–46, Mitteilungen über „Mehr“); die Reiterleiste bleibt. */
    expect(q).not.toContain('<header className="m-kopf">');
    expect(q).toContain('<nav className="m-tabs"');
  });
});
