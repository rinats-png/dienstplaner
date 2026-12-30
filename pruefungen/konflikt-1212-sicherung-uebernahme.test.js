/* ==========================================================================
   Zwei Befunde 12.12.: (1) POST /api/sicherung ohne Antwort: Zeitgrenze, Ausgang offen, nächster Versuch sendet neu.
   (2) Übernahme der Selbstplanung: ein anders belegter Tag ist VOR der Übernahme sichtbar, nicht vorausgewählt,
   nicht wählbar; die bestehende Einteilung bleibt.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Warndialog } from "../src/ansichten/warndialog.jsx";
import { belegtDurch, ueberHoechstzahl } from "../src/lib/selbstplanung.js";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("Sicherung ohne Antwort", () => {
  it("bricht nach der Zeitgrenze ab, meldet den Ausgang als offen und hält keinen weiteren Aufruf fest", async () => {
    vi.useFakeTimers();
    const gesendet = [];
    vi.stubGlobal("fetch", (url, opt) => {
      if (!String(url).endsWith("/api/sicherung")) return Promise.reject(new TypeError("kein Netz"));
      gesendet.push(url);
      return new Promise((_, nein) => opt.signal?.addEventListener("abort", () => nein(new DOMException("abgebrochen", "AbortError"))));
    });
    const SP = await import("../src/speicher.js");
    const erster = SP.sicherung().then(() => "ok", (e) => e.message);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE);
    expect(await erster).toMatch(/ob die Sicherung angelegt wurde, ist offen/);
    const zweiter = SP.sicherung().then(() => "ok", (e) => e.message);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE);
    await zweiter;
    expect(gesendet).toHaveLength(2);
  }, 60000);
});

const m = { dienstarten: [{ id: "F", name: "Frühdienst" }, { id: "N", name: "Nachtdienst" }], abweichungen: { "a|2027-01-04": "F" } };
const eintrag = (personId, idx, extra = {}) => ({ personId, datum: "2027-01-04", dienstId: "N", idx, befunde: [], person: null, da: null, ...extra });
const dialog = (geprueft) => renderToStaticMarkup(h(Warndialog, { sitz: { mandant: m, rolle: "leitung" }, onClose: () => {},
  vorgang: { geprueft, knopf: "Übernehmen", ausfuehren: () => {} } }));
const kaesten = (html) => html.match(/<input type="checkbox"[^>]*>/g) || [];
const knopf = (html) => /<button[^>]*>(?:(?!<\/button>).)*(?:Übernehmen \(\d+\)|Schließen)/.exec(html)[0];

describe("Selbstplanung übernehmen: belegter Tag", () => {
  it("belegtDurch nennt nur eine andere, bekannte Dienstart", () => {
    const e = { personId: "a", datum: "2027-01-04", dienstId: "N" };
    expect(belegtDurch(m, e)?.name).toBe("Frühdienst");
    expect(belegtDurch(m, { ...e, dienstId: "F" })).toBeNull();
    expect(belegtDurch(m, { ...e, personId: "b" })).toBeNull();
    expect(belegtDurch({ ...m, abweichungen: { "a|2027-01-04": "-" } }, e)).toBeNull();
  });
  it("markiert, begründet, nicht vorausgewählt und nicht wählbar; der freie Eintrag bleibt vorausgewählt", () => {
    const html = dialog([eintrag("a", 0, { belegt: "Frühdienst" }), eintrag("b", 1)]);
    expect(html).toContain("Konflikt: an dem Tag bereits anders eingeteilt (Frühdienst)");
    expect(html).toContain("1 von 2 Einträgen");
    expect(html).not.toContain("Alle Einträge sind regelkonform");
    const [k] = kaesten(html);
    expect(k).toContain("disabled");
    expect(k).not.toContain("checked");
    expect(knopf(html)).toContain("Übernehmen (1)");
  });
  it("alles belegt: die Runde lässt sich trotzdem abschließen (ohne Übernahme)", () => {
    const html = dialog([eintrag("a", 0, { belegt: "Frühdienst" }), eintrag("b", 1, { belegt: "Frühdienst" })]);
    expect(knopf(html)).toContain("Schließen");
    expect(knopf(html)).not.toContain("disabled");
  });
  it("die Ansicht reicht den Konflikt an den Dialog und öffnet ihn auch ohne sonstigen Befund", () => {
    const q = readFileSync(new URL("../src/ansichten/selbstplanung.jsx", import.meta.url), "utf8");
    expect(q).toContain("belegt: belegtDurch(m, e)?.name");
    expect(q).toContain("immerZeigen: eintraege.some((e) => e.belegt");
  });
});

describe("Selbstplanung übernehmen: Höchstzahl Dienste je Woche, Einträge zusammen", () => {
  const person = (id, max) => ({ id, einschraenkungen: { maxDiensteWoche: max } });
  const betrieb = { ...m, abwesenheiten: [], einstellungen: {}, abweichungen: { "a|2027-01-04": "F" }, personen: [person("a", 3), person("b", null)] };
  const e = (personId, tag, dienstId = "N") => ({ personId, datum: `2027-01-${tag}`, dienstId });
  const plan = { ...betrieb, personen: betrieb.personen.map((p) => ({ ...p, eintritt: "2020-01-01" })) };
  it("markiert erst Plan und Einträge zusammen über der Grenze; andere Woche und Person ohne Grenze bleiben frei", () => {
    const r = ueberHoechstzahl(plan, [e("a", "05"), e("a", "06"), e("a", "07"), e("a", "12"), e("b", "05")]);
    expect(r.slice(0, 3)).toEqual(Array(3).fill("mit Plan und allen Einträgen der Runde 4 Dienste in der Woche, vereinbart höchstens 3"));
    expect(r.slice(3)).toEqual([null, null]);
    expect(ueberHoechstzahl(plan, [e("a", "05"), e("a", "06")])).toEqual([null, null]);
  });
  it("Dialog: markiert, nicht vorausgewählt, aber wählbar (keine Sperre durch die Markierung)", () => {
    const html = dialog([eintrag("a", 0, { ueber: "4 Dienste" }), eintrag("b", 1)]);
    expect(html).toContain("Höchstzahl überschritten: 4 Dienste");
    expect(html).toContain("1 von 2 Einträgen");
    const [k] = kaesten(html);
    expect(k).not.toContain("checked");
    expect(k).not.toContain("disabled");
  });
  it("die Ansicht reicht die Markierung an den Dialog und öffnet ihn auch ohne sonstigen Befund", () => {
    const q = readFileSync(new URL("../src/ansichten/selbstplanung.jsx", import.meta.url), "utf8");
    expect(q).toContain("ueber: ueber[idx]");
    expect(q).toContain("e.belegt || e.ueber");
  });
});
