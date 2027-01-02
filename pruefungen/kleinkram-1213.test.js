/* Kleine Befunde aus Browserdurchgängen (13.12.). Uhr fest. */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { anmeldeFaktorLage, fehlerNachEinrichtung } from "../src/betreiber-2fa.jsx";
import { arbeitssitzungAblegen, ANMELDEWEG_SCHLUESSEL } from "../src/lib/konto-api.js";
import { sitzungsendeKontoweg } from "../src/app/sitzungsende.js";

const lies = (pfad) => readFileSync(new URL(pfad, import.meta.url), "utf8");

describe("Betrieb → Daten: Drucken", () => {
  it("druckt den Aushangplan des laufenden Monats, nicht die Einstellungsseite", () => {
    const app = lies("../src/App.jsx");
    const karte = app.slice(app.indexOf("<CardHead>Daten</CardHead>"), app.indexOf("Sicherung exportieren</Btn>"));
    expect(karte).toContain("akt.aushangPDF(heute().slice(0, 7)");
    expect(karte).toContain('darf(sitz, "plan.view.unit")');
    expect(karte).toContain(">Aushangplan drucken</Btn>");
    expect(karte).not.toContain("window.print()");
  });
});

describe("Anmeldemaske: Hinweis nach der Einrichtung des zweiten Faktors", () => {
  it("„noch nicht eingerichtet“ verschwindet nach der Bestätigung, andere Meldungen bleiben", () => {
    const vorher = anmeldeFaktorLage({ message: "Pflicht.", zweifaktor: "einrichten" }).text;
    expect(vorher).toMatch(/noch nicht eingerichtet/);
    expect(fehlerNachEinrichtung(vorher)).toBeNull();
    expect(fehlerNachEinrichtung("Unbekannter Zugangscode.")).toBe("Unbekannter Zugangscode.");
  });
  it("die Bestätigung meldet es an die Maske", () => {
    expect(lies("../src/betreiber-2fa.jsx")).toContain("if (onEingerichtet) onEingerichtet();");
    expect(lies("../src/main.jsx")).toContain("onEingerichtet={() => setFehler(fehlerNachEinrichtung)}");
  });
});

describe("Sitzungsende: Anmeldeweg", () => {
  const reiter = () => { const w = new Map(); return { getItem: (k) => (w.has(k) ? w.get(k) : null),
    setItem: (k, v) => w.set(k, v), removeItem: (k) => w.delete(k) }; };
  it("nach Konto-Anmeldung gilt der Kontoweg, sonst das Codefeld", () => {
    const ablage = reiter();
    expect(sitzungsendeKontoweg(ablage)).toBe(false);
    arbeitssitzungAblegen("merkmal", ablage);
    expect(sitzungsendeKontoweg(ablage)).toBe(true);
    ablage.removeItem(ANMELDEWEG_SCHLUESSEL);
    expect(sitzungsendeKontoweg(ablage)).toBe(false);
  });
  it("Code und Demo entfernen den Merker; die Anmeldeseite stellt den Kontoweg nach vorn", () => {
    expect(lies("../src/speicher.js")).toContain("sessionStorage.removeItem(ANMELDEWEG_SCHLUESSEL);");
    const main = lies("../src/main.jsx");
    expect(main).toContain("useState(SITZUNGSENDE_KONTO)");
    expect(main).toContain('<KontoEinstieg F={C} start="anmelden" hinweis={SITZUNGSENDE_BEIM_START}');
  });
});

describe("Tauschbörse: eigene Abwesenheit als Hinweis", () => {
  let F, T, h, render;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
    F = await import("../src/lib/fachlogik.js");
    T = await import("../src/ansichten/tauschboerse.jsx");
    h = (await import("react")).createElement;
    render = (await import("react-dom/server")).renderToStaticMarkup;
  });
  afterAll(() => { vi.useRealTimers(); });

  const bild = (abwesend) => {
    const m = F.demobestand().mandanten[0];
    const [ich, anderer] = m.personen.filter((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
    m.abwesenheiten = abwesend ? [{ id: "x1", personId: ich.id, art: "urlaub", von: "2026-10-02", bis: "2026-10-02" }] : [];
    m.anfragen = [{ id: "t1", typ: "tausch", status: "offen", personId: anderer.id, partnerId: null, interessenten: [],
      von: "2026-10-02", bis: "2026-10-02", erstellt: "29.09.2026" }];
    return render(h(T.Tauschboerse, { sitz: { mandant: m, person: ich, rolle: ich.rolle }, akt: {} }));
  };
  it("abwesend: Hinweis, „Ich übernehme“ bleibt möglich", () => {
    const html = bild(true);
    expect(html).toContain("Du bist an diesem Tag als abwesend eingetragen (");
    expect(html).toContain("Ich übernehme");
    expect(html).not.toMatch(/disabled=""[^>]*>Ich übernehme/);
  });
  it("nicht abwesend: kein Hinweis", () => {
    expect(bild(false)).not.toContain("als abwesend eingetragen");
  });
  it("die Telefonansicht trägt denselben Hinweis", () => {
    expect(lies("../src/ansichten/mobil.jsx")).toContain("abwesendHinweis(abwArt(abwesend.art).label)");
  });
});
