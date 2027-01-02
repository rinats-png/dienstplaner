/* ==========================================================================
   E-13 BESTÄTIGUNGSAUFGABE (W8, 2026-12-03, Koordinator mit W7/W10)

   Eine vorläufige Planänderung der Schichtverantwortung erzeugt je Person mit
   Planfreigaberecht eine Aufgabe (planBestaetigen, server/lib/plan-vorlaeufig.mjs).
   POST /api/plan-mitteilung-bestaetigen { id, entscheidung }:
   - bestaetigen → verbindliche planGeaendert an die betroffene Person;
   - verwerfen → nur die Mitteilung, die Planänderung bleibt (Hinweistext);
   - Tag in nicht freigegebenem Monat → 409, Aufgabe bleibt offen und erledigt
     sich mit der Freigabe selbst;
   - Person entfernt (Art. 17) → die Aufgaben mit ihrem Bezug fallen weg.
   Nur Rollen mit darfPlanFreigeben, immer frische Sitzung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp as mkdtempP, rm as rmP } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren, darfPlanFreigeben } from "../server/lib/rechte.mjs";
import { aufgabeEntscheiden, aufgabeOffen, istAufgabe, VERWERFEN_HINWEIS, MONAT_NICHT_FREIGEGEBEN_TEXT, MONAT_ABGESCHLOSSEN_TEXT, AUFGABE_ART }
  from "../server/lib/plan-vorlaeufig.mjs";
import { ZUSTELLARTEN, nurVomServer, VORLAEUFIG_TEXT } from "../server/lib/mitteilungen.mjs";
import { ZUSTELLARTEN as CLIENT_ARTEN } from "../src/lib/zustellung.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const HEUTE = "2026-06-15";
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: rolle === "leitung" || rolle === "planer" ? "ALLE" : "e1",
  status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter")],
  abweichungen: {}, nachrichten: [], freigaben: { "2026-06": { stand: 1 } }, ...extra });
const bestand = (m = betrieb()) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const SV = { rolle: "subplaner", person: "s1", betrieb: 0 };
const PL = { rolle: "planer", person: "p1", betrieb: 0 };

/** Die Schichtverantwortung speichert eine planGeaendert über den PUT. */
function svSchreibt(g, mitteilung) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, SV)));
  gelesen.mandanten[0].nachrichten.unshift(mitteilung);
  const e = zusammenfuehren(g, gelesen, SV);
  expect(e && !e.verweigert, e && e.verweigert).toBe(true);
  return e;
}
const sv = (tag, extra = {}) => ({ id: `n-sv-${tag}`, personId: "a1", art: "planGeaendert", titel: `Dienst am ${tag} geändert`,
  text: "Neu: Früh statt frei", ziel: "meine", tag, ...extra });

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`)); });
afterAll(() => { vi.useRealTimers(); });

describe("Aufgaben entstehen beim PUT der Schichtverantwortung", () => {
  it("je Person mit Planfreigaberecht eine Aufgabe, nicht für die Schichtverantwortung selbst", () => {
    const e = svSchreibt(bestand(), sv("2026-06-20"));
    const n = e.mandanten[0].nachrichten;
    const aufgaben = n.filter(istAufgabe);
    expect(aufgaben.map((a) => a.personId).sort()).toEqual(["l1", "p1"]);
    for (const a of aufgaben) {
      expect(a).toMatchObject({ art: AUFGABE_ART, id: `n-vorl-n-sv-2026-06-20-${a.personId}` });
      expect(a.quelle).toMatchObject({ art: "vorlaeufig", nachricht: "n-sv-2026-06-20", personId: "a1", von: "s1",
        titel: "Dienst am 2026-06-20 geändert", text: "Neu: Früh statt frei", tag: "2026-06-20", entwurf: false });
    }
    expect(n.find((x) => x.id === "n-sv-2026-06-20")).toMatchObject({ art: "planVorlaeufig", text: VORLAEUFIG_TEXT });
  });
  it("ein zweites Speichern legt keine Aufgaben doppelt an", () => {
    const e1 = svSchreibt(bestand(), sv("2026-06-20"));
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(e1, SV)));
    const e2 = zusammenfuehren(e1, gelesen, SV);
    expect(e2.mandanten[0].nachrichten.filter(istAufgabe)).toHaveLength(2);
  });
  it("Planung selbst: verbindlich, keine Aufgabe", () => {
    const g = bestand();
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, PL)));
    gelesen.mandanten[0].nachrichten.unshift(sv("2026-06-20"));
    const e = zusammenfuehren(g, gelesen, PL);
    expect(e.mandanten[0].nachrichten.filter(istAufgabe)).toEqual([]);
    expect(e.mandanten[0].nachrichten.find((x) => x.id === "n-sv-2026-06-20").art).toBe("planGeaendert");
  });
  it("eine Aufgabe fälschen geht nicht (Art und Kennungen n-vorl-/n-bestaetigt- sind dem Server vorbehalten)", () => {
    expect(nurVomServer({ id: "n-x", art: AUFGABE_ART })).toBe(true);
    expect(nurVomServer({ id: "n-vorl-x-p1", art: "info" })).toBe(true);
    expect(nurVomServer({ id: "n-bestaetigt-x", art: "info" })).toBe(true);
  });
  it("Art planBestaetigen: keine Mail, kein Push, nicht dringend; Oberfläche gleich", () => {
    expect(ZUSTELLARTEN.planBestaetigen).toEqual({ mail: false, push: false, dringend: false });
    expect(CLIENT_ARTEN.planBestaetigen).toMatchObject({ mail: false, push: false, dringend: false });
  });
  it("Beschäftigte sehen die Aufgaben und den Originaltext nicht", () => {
    const e = svSchreibt(bestand(), sv("2026-06-20"));
    const a1 = bestandFuerRolle(e, { rolle: "mitarbeiter", person: "a1", betrieb: 0 }).mandanten[0].nachrichten;
    expect(a1.filter(istAufgabe)).toEqual([]);
    expect(JSON.stringify(a1)).not.toContain("Neu: Früh statt frei");
    /* Planung und Leitung sehen wie bisher alle Mitteilungen des Betriebs (voller Umfang). */
    expect(bestandFuerRolle(e, PL).mandanten[0].nachrichten.filter(istAufgabe)).toHaveLength(2);
  });
});

describe("Entscheiden (rein)", () => {
  const mitAufgaben = (tag, m) => svSchreibt(bestand(m), sv(tag)).mandanten[0];
  const entscheide = (m, id, entscheidung, sitz = PL) => aufgabeEntscheiden(m, { id, entscheidung, ich: sitz.person, rolle: sitz.rolle,
    darfFreigeben: darfPlanFreigeben, heute: HEUTE, am: `${HEUTE}T10:00:00Z` });

  it("bestaetigen: verbindliche planGeaendert an die Person mit dem Originalinhalt; alle Geschwister erledigt", () => {
    const m = mitAufgaben("2026-06-20");
    const e = entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "bestaetigen");
    expect(e.absage).toBeUndefined();
    const v = e.mandant.nachrichten.find((n) => n.id === "n-bestaetigt-n-sv-2026-06-20");
    expect(v).toMatchObject({ personId: "a1", art: "planGeaendert", dringend: true, titel: "Dienst am 2026-06-20 geändert",
      text: "Neu: Früh statt frei", quelle: { art: "vorlaeufigBestaetigt", nachricht: "n-sv-2026-06-20", von: "p1" } });
    expect(e.zustellen).toEqual(["n-bestaetigt-n-sv-2026-06-20"]);
    for (const a of e.mandant.nachrichten.filter(istAufgabe)) {
      expect(a.quelle.erledigt).toBe("bestaetigt");
      expect(aufgabeOffen(a, e.mandant, HEUTE)).toBe(false);
    }
    expect(entscheide(e.mandant, "n-vorl-n-sv-2026-06-20-l1", "bestaetigen", { rolle: "leitung", person: "l1" }).absage.daten.code).toBe("erledigt");
  });
  it("verwerfen: keine neue Mitteilung, die Aufgaben erledigt; der Hinweis sagt, dass die Planänderung bleibt", () => {
    const m = mitAufgaben("2026-06-20");
    const e = entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "verwerfen");
    expect(e.zustellen).toEqual([]);
    expect(e.mandant.nachrichten.some((n) => String(n.id).startsWith("n-bestaetigt-"))).toBe(false);
    expect(e.mandant.nachrichten.filter(istAufgabe).every((a) => a.quelle.erledigt === "verworfen")).toBe(true);
    expect(VERWERFEN_HINWEIS).toBe("Mitteilung verwerfen – die Planänderung selbst bleibt, bitte ggf. im Plan korrigieren.");
  });
  it("Tag in nicht freigegebenem Monat: 409, Aufgabe bleibt offen; nach der Freigabe erledigt sie sich selbst", () => {
    const m = mitAufgaben("2026-07-10");
    const a = m.nachrichten.find((n) => n.id === "n-vorl-n-sv-2026-07-10-p1");
    expect(a.quelle.entwurf).toBe(true);
    const e = entscheide(m, a.id, "bestaetigen");
    expect(e.absage.status).toBe(409);
    expect(e.absage.daten).toMatchObject({ code: "monat-nicht-freigegeben", meldung: MONAT_NICHT_FREIGEGEBEN_TEXT });
    expect(aufgabeOffen(a, m, HEUTE)).toBe(true);
    const freigegeben = { ...m, freigaben: { ...m.freigaben, "2026-07": { stand: 1 } } };
    expect(aufgabeOffen(a, freigegeben, HEUTE)).toBe(false);
    expect(entscheide(freigegeben, a.id, "bestaetigen").absage.daten.code).toBe("erledigt");
  });
  it("verwerfen geht auch im nicht freigegebenen Monat", () => {
    const m = mitAufgaben("2026-07-10");
    expect(entscheide(m, "n-vorl-n-sv-2026-07-10-p1", "verwerfen").absage).toBeUndefined();
  });
  it("Tag in abgeschlossenem Monat: bestaetigen -> 409 monat-abgeschlossen (keine Mitteilung), verwerfen bleibt erlaubt", () => {
    const m = { ...mitAufgaben("2026-06-20"), monatsabschluss: { "2026-06": { abgeschlossen: true } } };
    const e = entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "bestaetigen");
    expect(e.absage.status).toBe(409);
    expect(e.absage.daten).toMatchObject({ code: "monat-abgeschlossen", meldung: MONAT_ABGESCHLOSSEN_TEXT });
    expect(aufgabeOffen(m.nachrichten.find((n) => n.id === "n-vorl-n-sv-2026-06-20-p1"), m, HEUTE)).toBe(true);
    const v = entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "verwerfen");
    expect(v.absage).toBeUndefined();
    expect(v.zustellen).toEqual([]);
    expect(v.mandant.nachrichten.some((n) => String(n.id).startsWith("n-bestaetigt-"))).toBe(false);
    expect(v.mandant.nachrichten.filter(istAufgabe).every((a) => a.quelle.erledigt === "verworfen")).toBe(true);
  });
  it("Rechte: nur mit Planfreigaberecht, nur die eigene Aufgabe, nur bekannte Entscheidungen", () => {
    const m = mitAufgaben("2026-06-20");
    expect(entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "bestaetigen", SV).absage.status).toBe(403);
    expect(entscheide(m, "n-vorl-n-sv-2026-06-20-l1", "bestaetigen").absage.status).toBe(404);
    expect(entscheide(m, "n-sv-2026-06-20", "bestaetigen").absage.status).toBe(404);
    expect(entscheide(m, "n-vorl-n-sv-2026-06-20-p1", "loeschen").absage.status).toBe(400);
  });
});

describe("Art. 17: Aufgaben mit Bezug auf eine entfernte Person fallen weg", () => {
  it("nach dem Entfernen von a1 enthält der Bestand keine Aufgabe mit a1 mehr", () => {
    const e1 = svSchreibt(bestand(), sv("2026-06-20"));
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(e1, { rolle: "leitung", person: "l1", betrieb: 0 })));
    gelesen.mandanten[0].personen = gelesen.mandanten[0].personen.filter((p) => p.id !== "a1");
    const e2 = zusammenfuehren(e1, gelesen, { rolle: "leitung", person: "l1", betrieb: 0 });
    expect(e2 && !e2.verweigert, e2 && e2.verweigert).toBe(true);
    const rest = e2.mandanten[0].nachrichten.filter((n) => istAufgabe(n));
    expect(rest).toEqual([]);
    expect(JSON.stringify(e2.mandanten[0].nachrichten.filter((n) => n.personId !== "a1"))).not.toContain("Neu: Früh statt frei");
  });
});

describe("Route POST /api/plan-mitteilung-bestaetigen", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, B, laden, sitzungAnlegen, nr = 0;
  beforeAll(async () => {
    wurzel = await mkdtempP(path.join(tmpdir(), "centric-e13-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 60000);
  afterAll(async () => { if (wurzel) await rmP(wurzel, { recursive: true, force: true }); });
  async function anfrage(rumpf, token) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.19.0.${nr % 250}` };
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}/api/plan-mitteilung-bestaetigen`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
    let text = ""; try { text = await a.text(); } catch { /* leer */ }
    return { status: a.status, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  }
  const token = async (raum, rolle, p) => (await sitzungAnlegen({ bestand: raum, name: `V N${p}`, rolle, person: p, betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;

  it("Planung bestätigt: 200, verbindliche Mitteilung gespeichert; Schichtverantwortung 403; ohne Sitzung 401", async () => {
    const raum = "e13-route";
    const g = svSchreibt(bestand(), sv("2026-06-20"));
    await B.bestandSchreiben(laden(), raum, g, { durch: "Pruefung" });
    const ohne = await anfrage({ id: "n-vorl-n-sv-2026-06-20-p1", entscheidung: "bestaetigen" });
    expect(ohne.status).toBe(401);
    const s = await anfrage({ id: "n-vorl-n-sv-2026-06-20-s1", entscheidung: "bestaetigen" }, await token(raum, "subplaner", "s1"));
    expect(s.status).toBe(403);
    const a = await anfrage({ id: "n-vorl-n-sv-2026-06-20-p1", entscheidung: "bestaetigen" }, await token(raum, "planer", "p1"));
    expect(a.status, JSON.stringify(a.json)).toBe(200);
    expect(a.json).toMatchObject({ ok: true, ergebnis: "bestaetigt", mitteilungen: 1 });
    const nach = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(nach.nachrichten.find((n) => n.id === "n-bestaetigt-n-sv-2026-06-20")).toMatchObject({ personId: "a1", art: "planGeaendert" });
  });

  it("im Quelltext: frische Sitzung vor Bremse und Aktion, Rechte aus darfPlanFreigeben", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(d).toMatch(/if \(pfad === "plan-mitteilung-bestaetigen" && req\.method === "POST"\) \{\s*if \(!frisch\(s\)\) return neuAnmelden\(\);/);
    expect(d).toContain("darfFreigeben: darfPlanFreigeben");
  });
});

describe("Oberfläche: Postfach der Planung", () => {
  it("Hinweistext beim Verwerfen und Offen-Regel wie am Server", async () => {
    const ui = await import("../src/ansichten/nachrichten.jsx");
    expect(ui.VERWERFEN_HINWEIS).toBe(VERWERFEN_HINWEIS);
    const e = svSchreibt(bestand(), sv("2026-07-10"));
    const m = e.mandanten[0];
    const a = m.nachrichten.find((n) => n.id === "n-vorl-n-sv-2026-07-10-p1");
    const freigegeben = { ...m, freigaben: { ...m.freigaben, "2026-07": { stand: 1 } } };
    for (const mm of [m, freigegeben]) expect(ui.aufgabeOffen(a, mm)).toBe(aufgabeOffen(a, mm, HEUTE));
    expect(ui.aufgabeOffen({ ...a, quelle: { ...a.quelle, erledigt: "verworfen" } }, m)).toBe(false);
  });
  /* W10 Info 1: Die Leitung bestätigt genau das, was verschickt wird — Titel und Text getrennt und vollständig. */
  it("Aufgabe zeigt Titel und Text der verbindlichen Mitteilung getrennt und vollständig, gleich dem, was „bestaetigen“ verschickt", async () => {
    const ui = await import("../src/ansichten/nachrichten.jsx");
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const langText = `Neu: Nacht 22:00–06:00 statt Früh. ${"Bitte beachte die geänderte Übergabe. ".repeat(12)}`.slice(0, 500);
    const langTitel = `Dienst am 2026-06-21 geändert – ${"x".repeat(200)}`.slice(0, 120);
    for (const [titel, text] of [[langTitel, langText], ["Dienst geändert", ""]]) {
      const m = svSchreibt(bestand(), sv("2026-06-21", { titel, text })).mandanten[0];
      const a = m.nachrichten.find((n) => n.id === "n-vorl-n-sv-2026-06-21-p1");
      const gezeigt = ui.bestaetigungsInhalt(a, m);
      const e = aufgabeEntscheiden(m, { id: a.id, entscheidung: "bestaetigen", ich: "p1", rolle: "planer",
        darfFreigeben: darfPlanFreigeben, heute: HEUTE, am: `${HEUTE}T10:00:00Z` });
      const v = e.mandant.nachrichten.find((n) => n.id === "n-bestaetigt-n-sv-2026-06-21");
      expect([gezeigt.titel, gezeigt.text]).toEqual([v.titel, v.text]);
      expect([gezeigt.titel, gezeigt.text]).toEqual([titel, text]);
      expect(gezeigt.an).toBe("V Na1");
      const html = renderToStaticMarkup(h(ui.Nachrichten, { sitz: { mandant: m, person: { id: "p1" } },
        akt: { alleGelesen() {}, planMitteilungEntscheiden() {} }, onClose() {} }));
      expect(html).toContain(`>${v.titel.replace(/&/g, "&amp;")}</dd>`);
      expect(html).toContain(`>${v.text ? v.text.replace(/&/g, "&amp;") : "(ohne Text)"}</dd>`);
    }
  });
  it("Knöpfe und Aufruf: nur Kennung und Entscheidung an den Server, danach nachladen", () => {
    const v = readFileSync(path.join(WURZEL, "src/ansichten/nachrichten.jsx"), "utf8");
    expect(v).toContain('akt.planMitteilungEntscheiden(n.id, "bestaetigen")');
    expect(v).toContain('akt.planMitteilungEntscheiden(n.id, "verwerfen")');
    const sp = readFileSync(path.join(WURZEL, "src/speicher.js"), "utf8");
    expect(sp).toContain('ruf("plan-mitteilung-bestaetigen", { method: "POST", body: JSON.stringify({ id, entscheidung }) })');
    const pl = readFileSync(path.join(WURZEL, "src/app/aktionen/plan.js"), "utf8");
    expect(pl).toMatch(/planMitteilungEntscheiden: async \(id, entscheidung\) => \{[\s\S]{0,200}SP\.planMitteilungEntscheiden\(id, entscheidung\)/);
    expect(pl).toContain("await serverstandNachladen((s2) => s2)");
    expect(pl).toContain("planMitteilungFehlertext(status, daten)");
  });
  it("Fehlertext: 409 monat-abgeschlossen, monat-nicht-freigegeben und konflikt liefern klare UI-Meldungen", async () => {
    const ui = await import("../src/ansichten/nachrichten.jsx");
    expect(ui.planMitteilungFehlertext(409, { code: "monat-abgeschlossen", meldung: "Server-Meldung Monat zu." }))
      .toBe("Server-Meldung Monat zu.");
    expect(ui.planMitteilungFehlertext(409, { code: "monat-abgeschlossen" }))
      .toBe("Dieser Monat ist abgeschlossen. Die Mitteilung kann nicht mehr geändert werden.");
    expect(ui.planMitteilungFehlertext(409, { code: "monat-nicht-freigegeben" }))
      .toContain("noch nicht freigegeben");
    expect(ui.planMitteilungFehlertext(409, { code: "konflikt" }))
      .toContain("Gleichzeitig geändert");
    expect(ui.planMitteilungFehlertext(409, { code: "erledigt" }))
      .toBe("Diese Aufgabe ist schon erledigt.");
    expect(ui.planMitteilungFehlertext(403, {})).toContain("Nur Leitung und Planung");
    expect(ui.planMitteilungFehlertext(500, null)).toBe("Die Aufgabe ließ sich nicht erledigen.");
  });
});
