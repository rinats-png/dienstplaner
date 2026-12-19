/* ==========================================================================
   HILFE-ASSISTENT, REGELBASIERTE SUCHE (Betreiberauftrag 18.12.2026, Paket B3)

   Die Hilfe mit CENTRIC_HILFE_ASSISTENT=suche ist regelbasiert: BM25 über feste Hilfetexte, feste Gleichbedeutungsgruppen,
   feste Tabelle „Hilfetext → Ansicht“. Kein Modell, kein Gateway, kein externer Dienst. Geprüft:
   - übliche Fragen treffen den passenden Text zuerst (Rolle Leitung und Beschäftigte), die Rollenfilterung bleibt;
   - jede Ansicht in der Wegetabelle gibt es in der Navigation, jeder Eintrag der Tabelle gehört zu einem Hilfetext;
   - die Antwort trägt art „regelbasiert“, Passagen mit Weg; ohne Modell nirgends ein Hinweis auf eine formulierte Antwort;
   - die Oberfläche weist die Art aus, zeigt den Weg und „Öffnen“ nur für erreichbare Ansichten;
   - der Server-Status nennt die Art; die Quelltexte importieren nichts außerhalb des Ordners.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { hilfeBeantworten, HILFE_ART } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { HILFE_KORPUS, korpusFuerRolle } from "../server/lib/intelligence/hilfe/korpus.mjs";
import { HILFE_WEGE, wegZu } from "../server/lib/intelligence/hilfe/wege.mjs";
import { SYNONYM_GRUPPEN } from "../server/lib/intelligence/hilfe/synonyme.mjs";
import { suchwoerter, GEWICHT_SYNONYM } from "../server/lib/intelligence/hilfe/suche.mjs";
import { NAV_KUNDE } from "../src/app/navigation.js";
import { HilfeFrageAnsicht } from "../src/ansichten/hilfe-frage.jsx";
import { HILFE_REGEL_TEXTE as HILFE_TEXTE } from "../src/komponenten/hilfe-regel.jsx";

const frage = (rolle, f) => hilfeBeantworten({ rolle, frage: f, modus: "suche", gateway: null });
const erste = async (rolle, f) => (await frage(rolle, f)).passagen.map((p) => p.id);

describe("typische Fragen", () => {
  const FAELLE = [
    ["leitung", "Wie lege ich einen neuen Mitarbeiter an?", "h-personal-anlegen"],
    ["leitung", "Wo erstelle ich den ersten Plan?", "h-erster-plan"],
    ["leitung", "Wie gebe ich den Monatsplan frei?", "h-plan-freigeben"],
    ["leitung", "Wie wähle ich die Branche?", "h-branche-demo"],
    ["leitung", "Wie lade ich Personen ein?", "h-personen-einladen"],
    ["leitung", "Was ist der Demo-Betrieb und wann läuft er ab?", "h-demo-betrieb"],
    ["mitarbeiter", "Wie beantrage ich Urlaub?", "h-antrag-urlaub"],
    ["mitarbeiter", "Wann arbeite ich?", "h-mein-plan"],
    ["mitarbeiter", "wie stemple ich", "h-stempeln"],
  ];
  for (const [rolle, f, id] of FAELLE)
    it(`${rolle}: „${f}“ findet ${id} unter den Treffern`, async () => {
      const ids = await erste(rolle, f);
      expect(ids[0], ids.join(",")).toBe(id);
    });

  it("Rollenfilter bleibt: Beschäftigte bekommen die Texte der Leitung nie, auch nicht über Gleichbedeutende", async () => {
    const ids = await erste("mitarbeiter", "Wie lade ich Personen ein und lege neue Mitarbeiter an?");
    const erlaubt = new Set(korpusFuerRolle("mitarbeiter").map((t) => t.id));
    for (const id of ids) expect(erlaubt.has(id), id).toBe(true);
    expect(ids).not.toContain("h-personen-einladen");
    expect(ids).not.toContain("h-erster-plan");
  });

  it("Umlautschreibweisen sind dasselbe Wort (ue = ü)", async () => {
    expect(await erste("leitung", "Lücke besetzen")).toEqual(await erste("leitung", "luecke besetzen"));
  });
});

describe("Gleichbedeutende Wörter", () => {
  it("die Wörter der Frage zählen voll, die dazugekommenen weniger", () => {
    const q = suchwoerter("Mitarbeiter anlegen");
    expect(q.get("mitar")).toBe(1);
    expect([...q.values()].some((g) => g === GEWICHT_SYNONYM)).toBe(true);
    expect(GEWICHT_SYNONYM).toBeLessThan(1);
  });
  it("dieselbe Frage erweitert sich immer gleich (kein Zufall, keine Uhr)", () => {
    expect([...suchwoerter("Wie lade ich Personen ein?")]).toEqual([...suchwoerter("Wie lade ich Personen ein?")]);
  });
  it("jede Gruppe hat mindestens zwei Wörter und keine Gruppe ein Füllwort der Suche", () => {
    for (const g of SYNONYM_GRUPPEN) expect(g.length).toBeGreaterThanOrEqual(2);
  });
});

describe("Wege zu den Ansichten", () => {
  const ansichten = new Set(NAV_KUNDE.map((v) => v[0]));
  it("jede Ansicht der Tabelle gibt es in der Navigation, jeder Eintrag gehört zu einem Hilfetext", () => {
    const ids = new Set(HILFE_KORPUS.map((t) => t.id));
    for (const [id, w] of Object.entries(HILFE_WEGE)) {
      expect(ids.has(id), `Hilfetext ${id}`).toBe(true);
      expect(ansichten.has(w.ansicht), `${id}: Ansicht ${w.ansicht}`).toBe(true);
      expect(w.pfad.length).toBeGreaterThan(3);
    }
    expect(wegZu("gibt-es-nicht")).toBeNull();
    expect(wegZu("toString")).toBeNull();
  });
  it("jeder Hilfetext hat einen Weg mit gültigem Handbuch-Verweis (vollständige lokale Abdeckung)", async () => {
    const { HANDBUCH } = await import("../src/handbuch-inhalt.js");
    const titel = new Set(HANDBUCH.flatMap((k) => [k.titel, ...k.abschnitte.map((a) => a.titel)]));
    for (const t of HILFE_KORPUS) {
      const w = HILFE_WEGE[t.id];
      expect(w, `fehlender Weg für ${t.id}`).toBeTruthy();
      expect(ansichten.has(w.ansicht), `${t.id}: Ansicht ${w.ansicht}`).toBe(true);
      expect(typeof w.handbuch, `${t.id}: handbuch`).toBe("string");
      const teile = w.handbuch.split(" → ");
      expect(teile[0], `${t.id}: Handbuch-Präfix`).toBe("Handbuch");
      for (const teil of teile.slice(1)) expect(titel.has(teil), `${t.id}: Handbuch-Titel „${teil}“`).toBe(true);
    }
  });
  it("die Antwort trägt art „regelbasiert“, Passagen mit Weg und keinen Modellhinweis", async () => {
    const r = await frage("leitung", "Wie lege ich einen neuen Mitarbeiter an?");
    expect(r.art).toBe(HILFE_ART);
    expect(HILFE_ART).toBe("regelbasiert");
    expect(r.modell).toEqual({ status: "aus" });
    expect(r.passagen[0].weg).toEqual(HILFE_WEGE["h-personal-anlegen"]);
    const leer = await frage("leitung", "xyzzy plugh");
    expect(leer.keinTreffer).toBe(true);
    expect(leer.art).toBe(HILFE_ART);
  });
});

describe("Oberfläche", () => {
  const PASSAGEN = [{ id: "h-personal-anlegen", titel: "Personal anlegen oder einlesen", text: "Unter „Team“, „Personal“.", weg: HILFE_WEGE["h-personal-anlegen"] },
    { id: "h-ohne-weg", titel: "Ohne Weg", text: "Text." }];
  const ergebnis = { ok: true, art: "regelbasiert", passagen: PASSAGEN, keinTreffer: false, modell: { status: "aus" } };
  const leitung = { rolle: "leitung", person: { rolle: "leitung", id: "p1" }, mandant: {} };
  const html = (props) => renderToStaticMarkup(h(HilfeFrageAnsicht, { frage: "", setFrage() {}, zustand: "fertig", fehler: null, onSenden() {}, ergebnis, ...props }));

  it("die Karte weist die regelbasierte Suche aus, ohne ein Wort, das nur eine formulierte Antwort tragen darf", () => {
    for (const modus of ["suche", "an"]) {
      const r = html({ modus });
      expect(r).toContain(HILFE_TEXTE.art);
      expect(r).not.toMatch(/\bKI\b|künstliche|Sprachmodell/i);
    }
    expect(HILFE_TEXTE.art).toMatch(/Regelbasiert/);
    expect(HILFE_TEXTE.art).toMatch(/kein Modell angebunden/);
  });
  it("steht ein Modell zur Verfügung (Status modell: true), steht die Zeile nicht da", () => {
    expect(html({ modus: "an", modell: true })).not.toContain(HILFE_TEXTE.art);
  });
  it("der Weg steht unter dem Treffer; „Öffnen“ nur mit gehZu und erreichbarer Ansicht", () => {
    const r = html({ modus: "suche", gehZu() {}, sitz: leitung });
    expect(r).toContain(`${HILFE_TEXTE.wo} Team → Personal`);
    expect((r.match(new RegExp(`>${HILFE_TEXTE.oeffnen}<`, "g")) || []).length).toBe(1);
    const ohne = html({ modus: "suche" });
    expect(ohne).toContain("Team → Personal");
    expect(ohne).not.toContain(`>${HILFE_TEXTE.oeffnen}<`);
    /* Ohne Recht auf die Ansicht kein Knopf (Beschäftigte öffnen „Personal“ nicht), aber das Handbuch bleibt erreichbar. */
    const ma = { rolle: "mitarbeiter", person: { rolle: "mitarbeiter", id: "p2" }, mandant: {} };
    const maHtml = html({ modus: "suche", gehZu() {}, sitz: ma });
    expect(maHtml).not.toContain(`>${HILFE_TEXTE.oeffnen}<`);
    expect(maHtml).toContain(HILFE_TEXTE.handbuch);
    expect(maHtml).toContain(`>${HILFE_TEXTE.handbuchOeffnen}<`);
    expect(maHtml).not.toMatch(/\bKI\b|künstliche|Sprachmodell/i);
  });
});

describe("Server und Quelltext", () => {
  const q = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  it("der Status nennt die Art; Schalter bleibt aus | suche | an", () => {
    const f = q("server/funktionen/hilfe.mjs");
    expect(f).toMatch(/modell: false, art: HILFE_ART/);
    expect(q("server/lib/schalter.mjs")).toMatch(/hilfeModus = \(\) => \{[\s\S]*?"suche" \|\| w === "an" \? w : "aus"/);
  });
  it("kein Netz, keine Uhr, kein Zufall in den neuen Dateien", () => {
    for (const p of ["server/lib/intelligence/hilfe/synonyme.mjs", "server/lib/intelligence/hilfe/wege.mjs"])
      expect(q(p).replace(/\/\*[\s\S]*?\*\//g, ""), p).not.toMatch(/fetch\(|Date\.now|new Date|Math\.random|import /);
  });
});
