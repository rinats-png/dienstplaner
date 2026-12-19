/* ==========================================================================
   TELEFON: „KALENDER ABONNIEREN“ FÜHRT ZUM ECHTEN ABO (W9-B2, 2026-12-03)

   Befund W9-B2 (docs/acc45/W9-BEFUNDE-2026-12-03.md): „Mehr → Kalender
   abonnieren“ lud nur eine Datei des laufenden Monats herunter (exportICS) —
   kein Abo, keine Aktualisierung. Jetzt:
     1. Der Eintrag öffnet ein Blatt mit dem Abo-Feed des Servers (dieselben
        Aktionen wie in den Einstellungen: kalenderEinrichten, kalenderLoeschen),
        Erklärung, Einrichten bzw. Neu erzeugen, Verweis kopieren, Entfernen.
     2. Dieselben Rechte wie in den Einstellungen: nur Personen im Schichtdienst
        (imSchichtdienst !== false); sonst kein Eintrag und kein Blatt. Der
        Server bindet den Feed ohnehin an die eigene Person (kalender.mjs).
     3. Der einmalige Download bleibt als eigene, klar benannte Aktion im Blatt;
        der Eintrag selbst lädt nichts herunter.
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
let F, M, KA;
beforeAll(async () => {
  F = await import("../src/lib/fachlogik.js");
  M = await import("../src/ansichten/mobil.jsx");
  KA = await import("../src/komponenten/kalender-abo.jsx");
}, LIMIT);

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const person = (m, extra = {}) => ({ ...(m.personen.find((x) => x.rolle === "mitarbeiter") || m.personen[0]), ...extra });

/** Protokollierende Aktionen. */
function aktionen() {
  const aufrufe = [];
  const akt = new Proxy({}, { get: (_, name) => (...a) => { aufrufe.push([name, ...a]); return Promise.resolve(); } });
  return { akt, aufrufe };
}
/** Alle Knöpfe (Elemente mit onClick) im Baum einer hakenfreien Komponente, mit ihrem Text. */
function knoepfe(el) {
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
}
const mehrEintraege = (m, p, akt, oeffnen) => {
  LISTEN.length = 0;
  renderToStaticMarkup(h(M.MMehr, { sitz: { rolle: "kunde", mandant: m, person: p }, akt, oeffnen, aufRechner() {} }));
  return LISTEN[LISTEN.length - 1];
};

describe("W9-B2: Telefon „Mehr → Kalender abonnieren“", () => {
  it("der Eintrag öffnet das Abo-Blatt und lädt nichts herunter", () => {
    const m = lindenhof(); const p = person(m);
    const { akt, aufrufe } = aktionen(); const geoeffnet = [];
    const e = mehrEintraege(m, p, akt, (w) => geoeffnet.push(w)).find((x) => x.key === "ics");
    expect(e.titel).toBe("Kalender abonnieren");
    expect(e.unten).toMatch(/aktualisiert sich/);
    e.onClick();
    expect(geoeffnet).toEqual(["kalender"]);
    expect(aufrufe.map((a) => a[0])).not.toContain("exportICS");
  });

  it("dieselben Rechte wie in den Einstellungen: nicht im Schichtdienst → kein Eintrag, kein Blattinhalt", () => {
    const m = lindenhof(); const p = person(m, { imSchichtdienst: false });
    const { akt } = aktionen();
    expect(mehrEintraege(m, p, akt, () => {}).some((x) => x.key === "ics")).toBe(false);
    expect(KA.KalenderAbo({ p, akt, melde: () => {} })).toBeNull();
    expect(KA.kalenderAboErlaubt({ mandant: m, person: p })).toBe(false);
    expect(KA.kalenderAboErlaubt({ mandant: m, person: person(m) })).toBe(true);
    expect(KA.kalenderAboErlaubt({ mandant: m, person: null })).toBe(false);
    /* Die Einstellungen prüfen wörtlich dasselbe. */
    expect(lies("src/ansichten/einstellungen.jsx")).toContain("sitz.mandant && sitz.person && sitz.person.imSchichtdienst !== false");
  });

  it("ohne Verweis: Erklärung und „Einrichten“ (Serverfeed), Download nur als eigene, benannte Aktion", async () => {
    const m = lindenhof(); const p = person(m, { kalenderVerweis: null });
    const { akt, aufrufe } = aktionen(); const meldungen = [];
    const el = KA.KalenderAbo({ p, akt, melde: (t) => meldungen.push(t) });
    const t = text(el);
    expect(t).toMatch(/Apple, Google oder Outlook/);
    expect(t).toMatch(/aktualisiert sich (dann )?von selbst/);
    const k = knoepfe(el).map((x) => x.text);
    expect(k).toEqual(["Einrichten", "Nur diesen Monat als Datei herunterladen"]);
    await knoepfe(el)[0].klick();
    expect(aufrufe[0]).toEqual(["kalenderEinrichten"]);
    expect(meldungen).toEqual(["Kalender eingerichtet."]);
    knoepfe(el)[1].klick();
    expect(aufrufe[1]).toEqual(["exportICS", p.id]);
    expect(t).toMatch(/aktualisiert sich nicht/);
  });

  it("mit Verweis: Verweis sichtbar, kopieren, neu erzeugen, entfernen", async () => {
    const m = lindenhof(); const verweis = "https://beispiel.invalid/kalender/feed/abc.ics";
    const p = person(m, { kalenderVerweis: verweis });
    const { akt, aufrufe } = aktionen(); const meldungen = [];
    const kopiert = [];
    vi.stubGlobal("navigator", { clipboard: { writeText: (s) => { kopiert.push(s); return Promise.resolve(); } } });
    try {
      const el = KA.KalenderAbo({ p, akt, melde: (t) => meldungen.push(t) });
      expect(text(el)).toContain(verweis);
      expect(text(el)).toMatch(/Nicht öffentlich teilen/);
      const k = knoepfe(el);
      expect(k.map((x) => x.text)).toEqual(["Verweis kopieren", "Neu erzeugen", "Entfernen", "Nur diesen Monat als Datei herunterladen"]);
      await k[0].klick(); expect(kopiert).toEqual([verweis]);
      await k[1].klick(); await k[2].klick();
      expect(aufrufe.map((a) => a[0])).toEqual(["kalenderEinrichten", "kalenderLoeschen"]);
      expect(meldungen).toEqual(["Verweis kopiert.", "Neuer Verweis erzeugt.", "Kalender abgeschaltet."]);
      /* „Im Kalender öffnen“: webcal-Schema, damit das Telefon das Abo anbietet. */
      expect(KA.webcal(verweis)).toBe("webcal://beispiel.invalid/kalender/feed/abc.ics");
      expect(renderToStaticMarkup(el)).toMatch(/<a [^>]*href="webcal:\/\/beispiel\.invalid\/kalender\/feed\/abc\.ics"[^>]*>Im Kalender öffnen<\/a>/);
    } finally { vi.unstubAllGlobals(); }
  });

  /* W9-Sichtprüfung 03.12.2026 (dunkel, 390 px): Die Erklärtexte hatten Kontrast 1,63 — die Stile standen auf
     Modulebene und hielten C.dim des hellen Themas fest (themaSetzen tauscht die Werte in C erst später). */
  it("Farben folgen dem Thema: nach dem Umschalten auf Dunkel stehen die dunklen Werte im Blatt", async () => {
    const { C, C_DUNKEL, C_HELL } = await import("../src/farben.js");
    const m = lindenhof(); const p = person(m, { kalenderVerweis: "https://beispiel.invalid/k.ics" });
    const { akt } = aktionen();
    try {
      Object.assign(C, C_DUNKEL);
      const html = renderToStaticMarkup(h(KA.KalenderAbo, { p, akt, melde: () => {} }));
      expect(C_DUNKEL.dim).not.toBe(C_HELL.dim);
      expect(html).toContain(`color:${C_DUNKEL.dim}`);
      expect(html).not.toContain(`color:${C_HELL.dim}`);
    } finally { Object.assign(C, C_HELL); }
  });

  it("die Telefonschale zeigt das Blatt nur mit Recht und mit dem Baustein KalenderAbo", () => {
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain('<MBlatt offen={blatt === "kalender" && kalenderAboErlaubt(sitz)} onClose={() => setBlatt(null)} titel="Kalender abonnieren">');
    expect(q).toContain("<KalenderAbo p={p} akt={akt} melde={akt.melde} />");
    expect(q).not.toMatch(/key: "ics"[^\n]*exportICS/);
  });
});
