/* W4, Auftrag des Koordinators (2026-12-03), Basis acc45 1ae89004:
     (1) Personalakte: Die Qualifikationsknöpfe sind Umschalter — sie sagen ihren Zustand mit aria-pressed, nicht nur
         über Farbe und Haken (WCAG 4.1.2). Bedienung unverändert: akt.toggleQual(p.id, q.id).
     Kopfknopf: Ausnahme kopf-akzent (Referenz 06 zeigt „Krankmeldung erfassen“ im Akzent, Hinweis W3). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  A = await import("../src/ansichten/personalakte.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => undefined });

describe("(1) Personalakte: Qualifikationen als Umschalter", () => {
  it("jeder Qualifikationsknopf trägt aria-pressed passend zum Stand der Person, type=button", () => {
    const m = structuredClone(F.demobestand().mandanten[0]);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const ziel = m.personen.find((p) => p.rolle === "mitarbeiter" && (p.qualifikationen || []).length > 0);
    expect(m.qualifikationen.length).toBeGreaterThan(1);
    const html = renderToStaticMarkup(h(A.Personalakte, { sitz: { rolle: "kunde", mandant: m, person: leitung },
      personId: ziel.id, ym: "2026-11", akt, onClose: () => {} }));
    for (const q of m.qualifikationen) {
      const an = ziel.qualifikationen.includes(q.id);
      const knopf = new RegExp(`<button[^>]*aria-pressed="${an}"[^>]*>(<svg[\\s\\S]*?</svg>)?${q.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</button>`);
      expect(html, q.name).toMatch(knopf);
    }
    expect(lies("src/ansichten/personalakte.jsx")).toContain("onClick={() => akt.toggleQual(p.id, q.id)}");
  });
});

/* (2) Kapazität in „Anträge“ (W1-Beobachtung: „0 % abwesend“ in der Woche eines 2-Tage-Urlaubsantrags).
   Ursache: Hervorgehoben wird die Woche des MARKIERTEN Antrags; die Zahl rechnete aber nur mit den ANGEHAKTEN Anträgen
   (Probe). Ohne Haken stand in der hervorgehobenen Woche der Stand ohne den Antrag — „0 %“, obwohl der Antrag genau diese
   Woche betrifft. Zweitens rundete eine einzelne Abwesenheit in großen Betrieben (über 200 Personen) auf „0 %“.
   Behoben: In hervorgehobenen Wochen steht zusätzlich der Wert mit dem markierten Antrag; unter 1 % heißt „unter 1 %“,
   nie „0 %“, solange jemand fehlt. Die Rechnung (wochenKapazitaet, Stand frei/eng/kippt) bleibt unverändert. */
describe("(2) Kapazität: Abwesenheitsquote", () => {
  const offenerAntrag = (m) => m.anfragen.find((a) => a.typ === "abwesenheit" && a.status === "offen");
  it("wochenQuote rechnet wie wochenKapazitaet; ein 2-Tage-Antrag zählt seine Person in seiner Woche", async () => {
    const P = await import("../src/lib/planhilfen.js");
    const m = F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
    const a = offenerAntrag(m);
    const wk = P.wochenKapazitaet(m, 8, [a]);
    for (const w of wk) expect(P.wochenQuote(m, w.von, [a]).quote, w.von).toBe(w.quote);
    const i = wk.findIndex((w) => a.von <= w.bis && a.bis >= w.von);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(P.wochenQuote(m, wk[i].von, [a]).abwesend).toBe(P.wochenQuote(m, wk[i].von, []).abwesend + 1);
  });
  it("abwesendText: unter 1 % statt 0 %, solange jemand fehlt; 0 % nur bei niemandem", async () => {
    const P = await import("../src/lib/planhilfen.js");
    expect(P.abwesendText({ quote: 0, abwesend: 0 })).toBe("0 %");
    expect(P.abwesendText({ quote: 0, abwesend: 1 })).toBe("unter 1 %");
    expect(P.abwesendText({ quote: 12, abwesend: 7 })).toBe("12 %");
  });
  it("Ansicht: die hervorgehobene Woche nennt den Wert mit dem markierten Antrag („mit Antrag …“)", async () => {
    const { AntraegeGeteilt } = await import("../src/ansichten/antraegegeteilt.jsx");
    const m = structuredClone(F.demobestand().mandanten.find((x) => x.id === "m-lindenhof"));
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const wer = m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
    /* Genau ein offener 2-Tage-Urlaubsantrag in der Woche ab 14.12. (Demo ohne Abwesenheiten dort: vorher „0 %“). */
    m.anfragen = [{ id: "t1", personId: wer.id, typ: "abwesenheit", art: "urlaub", von: "2026-12-15", bis: "2026-12-16",
      status: "offen", freigaben: [], text: "" }];
    m.abwesenheiten = m.abwesenheiten.filter((a) => !(a.personId === wer.id && a.von <= "2026-12-20" && a.bis >= "2026-12-14"));
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { rolle: "kunde", mandant: m, person: leitung }, akt }));
    const t = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toMatch(/ab 14\.12\. [^·]*abwesend · mit Antrag (unter 1|[1-9]\d*) %/);
    expect((t.match(/mit Antrag/g) || []).length).toBe(1);
  });
});

describe("Kopfknopf: Ausnahme im Akzent", () => {
  it("die dunkle Pille gilt nicht für Knöpfe mit kopf-akzent", () => {
    const s = lies("src/v4/app-stil.js");
    expect(s).toContain("div:has(> h1.titel) + div .btn-primary:not(.kopf-akzent){background:var(--v4-text);");
    expect(s).toContain("div:has(> h1.titel) + div .btn-primary:not(.kopf-akzent):hover{");
  });
  it("Stichprobe gegen die Referenzen 13, 16, 18: Anlegen-Knopf im Kopf als dunkle Pille mit „+“ (mit-plus)", () => {
    for (const [d, knopf] of [["src/ansichten/sondereinsaetze.jsx", "Einsatz anlegen"],
      ["src/ansichten/offeneschichten.jsx", "Lücke ausschreiben"], ["src/ansichten/tauschboerse.jsx", "Gesuch einstellen"]]) {
      const q = lies(d);
      const i = q.indexOf(knopf);
      expect(q.slice(q.lastIndexOf("<Btn", i), i), d).toContain('className="mit-plus"');
    }
  });
  it("06 Lagebild: „Krankmeldung erfassen“ bleibt Akzent wie Referenz 06 (kopf-akzent)", () => {
    expect(lies("src/ansichten/lagebild.jsx"))
      .toContain('<Btn kind="primary" className="kopf-akzent" onClick={() => akt.oeffneKrankmeldung(null)}>Krankmeldung erfassen</Btn>');
  });
});
