/* ==========================================================================
   W103: Datum und Monat als Pille im Seitenkopf (Referenzen 04 Übergabe, 21 Dienstbuch, 19 Wunschdienste)

   Restabweichungen laut design.json: „Datum als Eingabefeld statt Knopf“ (04, 21) und „Monatswahl im Kalender statt
   Knopf oben rechts“ (19). Geschlossen nur mit vorhandenen Bausteinen (Inp, Btn, Icon, .seg) und Tokens:
   - 04/21: Das native Datumsfeld bleibt die Bedienung (Tastatur, Screenreader, Datumsauswahl des Systems) und steht
     als Glas-Pille mit Kalendersymbol rechts im Kopf. Beschriftet über aria-label; das Symbol ist verborgen.
   - 19: Als Seite stehen Zurück/Weiter und der Monat als Pille rechts im Kopf, der Hinweistext als Untertitel.
     Als Blatt (onClose) bleibt alles wie bisher. Keine Funktion entfällt.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
/** Der Kopf: alles von h1.titel bis zum Ende der rechten Gruppe (vor dem ersten Inhalt nach dem Kopf). */
const kopf = (html) => html.slice(html.indexOf('<h1 class="titel"'), html.indexOf('<h1 class="titel"') + 4000);
const pille = (html) => {
  const m = html.match(/<label class="kopf-datum">([\s\S]*?)<\/label>/);
  return m ? m[1] : null;
};

describe("21 Dienstbuch: Datum als Pille im Kopf", () => {
  it("natives Datumsfeld mit Beschriftung in der Kopfpille, Symbol verborgen, Wert = gewählter Tag", async () => {
    const { Dienstbuch } = await import("../src/ansichten/dienstbuch.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Dienstbuch, { sitz, akt }));
    const p = pille(kopf(html));
    expect(p, "Kopfpille").toBeTruthy();
    expect(p).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(p).toMatch(/<input[^>]*type="date"/);
    expect(p).toContain(`value="${HEUTE}"`);
    expect(p).toContain('aria-label="Tag des Dienstbuchs"');
    expect((html.match(/type="date"/g) || []).length).toBe(1);
  });
});

describe("04 Übergabe: Dienst-Umschalter, dann Datum als Pille ganz rechts", () => {
  it("Datum beschriftet (vorher ohne Namen), nach dem Umschalter; Umschalter und Datumsfeld bleiben", async () => {
    const { Schichtuebergabe } = await import("../src/ansichten/schichtuebergabe.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Schichtuebergabe, { sitz, akt }));
    const k = kopf(html);
    const p = pille(k);
    expect(p, "Kopfpille").toBeTruthy();
    expect(p).toMatch(/<input[^>]*type="date"/);
    expect(p).toMatch(/aria-label="Tag der (Übergabe|[^"]+)"/);
    expect(p).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(k.indexOf('class="seg" role="tablist"')).toBeGreaterThan(0);
    expect(k.indexOf('class="kopf-datum"')).toBeGreaterThan(k.indexOf('class="seg" role="tablist"'));
  });
});

describe("19 Wunschdienste: Monat als Pille oben rechts (Seite), Blatt unverändert", () => {
  it("Seite: Kopfgruppe mit Zurück, Monat und Weiter; Hinweistext als Untertitel; im Kalender keine zweite Monatszeile", async () => {
    const { Wunschdienste } = await import("../src/ansichten/wunschdienste.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "mitarbeiter");
    const html = renderToStaticMarkup(h(Wunschdienste, { sitz, akt }));
    const k = kopf(html);
    const gruppe = k.match(/<div class="seg kopf-monat" role="group" aria-label="Monat">([\s\S]*?)<\/div>/);
    expect(gruppe, "Monatsgruppe im Kopf").toBeTruthy();
    expect(gruppe[1]).toMatch(/<button[^>]*aria-label="Vorheriger Monat"/);
    expect(gruppe[1]).toMatch(/<button[^>]*aria-label="Nächster Monat"/);
    expect(gruppe[1]).toContain("November 2026");
    expect(gruppe[1]).toMatch(/aria-live="polite"/);
    expect(gruppe[1]).toMatch(/<svg[^>]*aria-hidden="true"/);
    const unter = k.match(/<p class="untertitel">([\s\S]*?)<\/p>/);
    /* W105: Untertitel einzeilig wie die Referenz (höchstens 120 Zeichen Text); der Satz zur Planung steht ohne
       Verlust unter dem Kalender. */
    expect(unter[1]).toContain("Einmal tippen für <b>möchte arbeiten</b>, zweimal für <b>lieber nicht</b>, dreimal zum Löschen.");
    expect(unter[1]).toContain("Wünsche sind keine Anträge.");
    expect(unter[1].replace(/<[^>]+>/g, "").length).toBeLessThanOrEqual(120);
    expect(html).toContain("Die Planung berücksichtigt Wünsche, soweit die Besetzung es zulässt.");
    /* Monat nur noch im Kopf (die dunkle Karte nennt ihn weiter als Bezug); Blätterknöpfe genau einmal. */
    expect((html.match(/aria-label="Vorheriger Monat"/g) || []).length).toBe(1);
    expect((html.match(/aria-label="Nächster Monat"/g) || []).length).toBe(1);
    expect((html.match(/dreimal zum Löschen/g) || []).length).toBe(1);
  });
  it("Blatt (onClose): Monatszeile und Hinweis wie bisher im Blatt, keine Kopfgruppe", async () => {
    const { Wunschdienste } = await import("../src/ansichten/wunschdienste.jsx");
    const q = lies("src/ansichten/wunschdienste.jsx");
    expect(q).toMatch(/\{onClose && \(<>[\s\S]{0,200}\{hinweis\}[\s\S]{0,300}aria-label="Vorheriger Monat"[\s\S]{0,300}aria-label="Nächster Monat"/);
    expect(q).toContain("if (onClose) return <Sheet open onClose={onClose} titel={titel} width={640}>{kern}</Sheet>;");
    expect(typeof Wunschdienste).toBe("function");
  });
});

describe("Stil: nur Tokens, Fokus sichtbar, Zielgröße", () => {
  it(".kopf-datum und .kopf-monat in src/v4/app-stil.js ohne Farbwerte, Fokusring am Feld bzw. an der Pille", () => {
    const s = lies("src/v4/app-stil.js");
    const regeln = s.match(/[^}\n]*\.kopf-(datum|monat)[^{]*\{[^}]*\}/g) || [];
    expect(regeln.length).toBeGreaterThanOrEqual(3);
    for (const r of regeln) {
      expect(r).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    }
    expect(s).toMatch(/\.kopf-datum\{[^}]*min-height:var\(--v4-ziel\)/);
    expect(s).toMatch(/\.kopf-datum:focus-within\{outline:var\(--v4-fokus-breite\) solid var\(--v4-focus\)/);
    expect(s).toMatch(/\.kopf-datum \.inp:focus\{outline:none;\}/);
  });
});

describe("W105 axe (vorbestehend): Einheitswahl mit Namen, Tagesknöpfe mit sichtbarem Text im Namen", () => {
  it("Einheitswahl: Name über ein umschließendes label (einheitwahl.jsx bleibt byte-gleich gepinnt)", async () => {
    const { Dienstbuch } = await import("../src/ansichten/dienstbuch.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Dienstbuch, { sitz, akt }));
    expect(html).toMatch(/<label[^>]*><span class="nurLeser">Einheit des Eintrags<\/span><select/);
    const { Schichtuebergabe } = await import("../src/ansichten/schichtuebergabe.jsx");
    expect(renderToStaticMarkup(h(Schichtuebergabe, { sitz, akt }))).toMatch(/<label><span class="nurLeser">Einheit<\/span><select/);
    expect(lies("src/ansichten/notizen.jsx")).toContain('<span className="nurLeser">Einheit der Notiz</span>');
  });
  it("Wunschtag: kein aria-label mehr; Name aus dem sichtbaren Text plus nurLeser-Ergänzung (Monat, Plan)", async () => {
    const { Wunschdienste } = await import("../src/ansichten/wunschdienste.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "mitarbeiter");
    m.wuensche = [{ personId: sitz.person.id, datum: "2026-11-20", art: "moechte" }];
    const html = renderToStaticMarkup(h(Wunschdienste, { sitz, akt }));
    const knoepfe = html.match(/<button[^>]*class="wunschtag"[^>]*>[\s\S]*?<\/button>/g) || [];
    expect(knoepfe.length).toBe(30);
    for (const k of knoepfe) expect(k).not.toMatch(/^<button[^>]*aria-label=/);
    const t20 = knoepfe.find((k) => />20<span class="nurLeser">/.test(k));
    expect(t20, "Tag 20").toBeTruthy();
    expect(t20).toContain('<span class="nurLeser">. November</span>');
    expect(t20).toMatch(/<span class="nurLeser">, <\/span>möchte arbeiten/);
  });
});

describe("W105 19: Raster und Kartenhöhe wie die Referenz", () => {
  it("Tagesraster mit 8 px Abstand, Kachel 64 px, Kalenderkarte breit bis zum unteren Rand", () => {
    const q = lies("src/ansichten/wunschdienste.jsx");
    expect((q.match(/gridTemplateColumns: "repeat\(7,1fr\)", gap: 8/g) || []).length).toBe(2);
    expect(q).toContain('<Card className="wunsch-kalender" style={{ padding: 22 }}>{kern}</Card>');
    const s = lies("src/v4/app-stil.js");
    expect(s).toMatch(/\.wunschtag\{[^}]*min-height:64px;/);
    expect(s).toMatch(/@media \(min-width:1025px\)\{:root\[data-v4-app\] \.wunsch-kalender\{min-height:calc\(100dvh - 325px\); box-sizing:border-box;\}\}/);
  });
});
