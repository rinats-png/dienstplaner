/* ==========================================================================
   TELEFON: „MEINE DATEN“ — Auskunft nach Artikel 15 im Mehr-Reiter (17.12.2026)

   Lücke: Die Auskunft über die eigene Person gab es nur in den Einstellungen der Rechneransicht. Beschäftigte im
   Schichtdienst arbeiten am Telefon. Jetzt: Mehr → Meine Daten → „Auskunft erzeugen“ (GET /api/auskunft ohne Personenangabe;
   der Server liefert immer die eigene Person der Sitzung, protokolliert sie und weist fremde Anfragen ab:
   pruefungen/exportwege-w5.test.js, pruefungen/w209-auskunft-fassungen.test.js).
   Geprüft: Eintrag und Blatt nur mit eigener Person im Betrieb, Ablauf (Datei, Ersatztext, Ablehnung, Vorführbestand),
   der Eintrag steht im Quelltext der Telefonschale (kein Ausgabefenster am Telefon).
   ========================================================================== */
import { describe, it, expect, beforeAll, vi } from "vitest";
import { createElement as h, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

/* MehrListe abfangen: die Einträge werden direkt geprüft (kein DOM in den Tests). */
const LISTEN = [];
vi.mock("../src/komponenten/uebersichten-2.jsx", async (original) => ({ ...(await original()),
  MehrListe: ({ eintraege }) => { LISTEN.push(eintraege.filter(Boolean)); return null; } }));

const LIMIT = 120000;
let F, M, MD;
beforeAll(async () => {
  F = await import("../src/lib/fachlogik.js");
  M = await import("../src/ansichten/mobil.jsx");
  MD = await import("../src/komponenten/meine-daten.jsx");
}, LIMIT);

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const person = (m) => m.personen.find((x) => x.rolle === "mitarbeiter") || m.personen[0];
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const mehrEintraege = (m, p, oeffnen) => {
  LISTEN.length = 0;
  const akt = new Proxy({}, { get: () => () => Promise.resolve() });
  renderToStaticMarkup(h(M.MMehr, { sitz: { rolle: "kunde", mandant: m, person: p }, akt, oeffnen, aufRechner() {} }));
  return LISTEN[LISTEN.length - 1];
};
const knoepfe = (el) => {
  const out = [];
  const textVon = (x) => x == null || typeof x === "boolean" ? "" : typeof x === "string" || typeof x === "number" ? String(x)
    : Array.isArray(x) ? x.map(textVon).join("") : isValidElement(x) ? textVon(x.props.children) : "";
  const lauf = (x) => {
    if (Array.isArray(x)) return x.forEach(lauf);
    if (!isValidElement(x)) return;
    if (typeof x.props.onClick === "function") out.push({ text: textVon(x.props.children).trim(), klick: x.props.onClick });
    lauf(x.props.children);
  };
  lauf(el);
  return out;
};

describe("Telefon: Mehr → Meine Daten (Auskunft nach Artikel 15)", () => {
  it("der Eintrag steht im Mehr-Reiter und öffnet das Blatt „daten“", () => {
    const m = lindenhof(); const p = person(m); const geoeffnet = [];
    const e = mehrEintraege(m, p, (w) => geoeffnet.push(w)).find((x) => x.key === "daten");
    expect(e.titel).toBe("Meine Daten");
    expect(e.unten).toMatch(/Artikel 15/);
    e.onClick();
    expect(geoeffnet).toEqual(["daten"]);
  });

  it("Rechte wie „Deine Daten“ in den Einstellungen: nur mit eigener Person in einem Betrieb", () => {
    const m = lindenhof(); const p = person(m);
    expect(MD.meineDatenErlaubt({ mandant: m, person: p })).toBe(true);
    expect(MD.meineDatenErlaubt({ mandant: m, person: null })).toBe(false);
    expect(MD.meineDatenErlaubt({ mandant: null, person: p })).toBe(false);
    expect(MD.meineDatenErlaubt(null)).toBe(false);
    expect(mehrEintraege(m, p, () => {}).some((x) => x.key === "daten")).toBe(true);
    /* Die Einstellungen zeigen „Deine Daten“ unter derselben Bedingung (sitz.mandant). */
    expect(lies("src/ansichten/einstellungen.jsx")).toContain("{sitz.mandant ? (<Card>\n        <CardHead>Deine Daten</CardHead>");
  });

  it("Blatt: Erklärung, Knopf „Auskunft erzeugen“, anfangs kein Ersatztext", () => {
    const m = lindenhof(); const p = person(m);
    // Anfangszustand der Haken-Komponente über die Darstellung.
    const html = renderToStaticMarkup(h(MD.MeineDaten, { p, melde() {} }));
    expect(text(h(MD.MeineDaten, { p, melde() {} }))).toMatch(/Artikel 15 DSGVO.*protokolliert/);
    expect(html).toContain("Auskunft erzeugen");
    expect(html).not.toContain("<textarea");
  });

  it("angemeldet: ruft die Auskunft des Servers für die eigene Person (ohne Personenangabe) und meldet keinen Ersatztext", async () => {
    const m = lindenhof(); const p = person(m); const aufrufe = [];
    const erzeugen = async (anfrage, pid, o) => { aufrufe.push([anfrage, pid, typeof o.melde, typeof o.setAusgabe]); return true; };
    const r = await MD.meineAuskunft({ p, melde() {}, erzeugen, angemeldet: () => true, lokal: () => { throw new Error("nicht lokal"); } });
    expect(r).toBeNull();
    expect(aufrufe).toEqual([[undefined, p.id, "function", "function"]]);
  });

  it("gibt der Browser die Datei nicht frei, kommt der Text ins Blatt (kein Ausgabefenster am Telefon)", async () => {
    const m = lindenhof(); const p = person(m);
    const erzeugen = async (_a, _p, o) => { o.setAusgabe({ titel: "Datenauskunft", inhalt: "{\"person\":1}" }); return true; };
    expect(await MD.meineAuskunft({ p, melde() {}, erzeugen, angemeldet: () => true })).toBe("{\"person\":1}");
  });

  it("lehnt der Server ab, bleibt es bei seiner Meldung: keine Datei, kein Ersatztext", async () => {
    const m = lindenhof(); const p = person(m); const meldungen = [];
    const erzeugen = async (_a, _p, o) => { o.melde("Dieser Zugang ist keiner Person zugeordnet."); return false; };
    expect(await MD.meineAuskunft({ p, melde: (t) => meldungen.push(t), erzeugen, angemeldet: () => true })).toBeNull();
    expect(meldungen).toEqual(["Dieser Zugang ist keiner Person zugeordnet."]);
  });

  it("Vorführbestand im Browser (ohne Anmeldung): die lokale Aktion der Rechneransicht, kein Serveraufruf", async () => {
    const m = lindenhof(); const p = person(m); const lokal = [];
    const erzeugen = async () => { throw new Error("kein Server ohne Anmeldung"); };
    expect(await MD.meineAuskunft({ p, melde() {}, erzeugen, angemeldet: () => false, lokal: (pid) => { lokal.push(pid); } })).toBeNull();
    expect(lokal).toEqual([p.id]);
  });

  it("die Telefonschale hängt Eintrag und Blatt ein, mit der Aktion der Auskunft", () => {
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain("meineDatenErlaubt(sitz) && { key: \"daten\"");
    expect(q).toContain("<MeineDaten p={p} melde={akt.melde} lokal={akt.auskunftErzeugen} />");
    const k = lies("src/app/aktionen/einstellungen.js");
    expect(k).toContain("auskunftErzeugen: async (pid) =>");
    expect(k).toContain("auskunftVomServer(undefined, pid");
  });
});
