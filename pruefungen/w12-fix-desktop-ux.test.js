/* ==========================================================================
   W12-FIX-DESKTOP-UX — Gezielte Regressionstests für die 4 Desktop-/Rollen-Befunde:
     1. APP-P2-1: Betriebsrat-Startseite darf bei offenen Unterbesetzungsplätzen
        nicht „Nichts braucht heute deine Aufmerksamkeit. Der Plan trägt.“ oder
        „keine Lücken“ zeigen.
     2. APP-P2-2: Client-Rollenwechsel OL -> BR in der Vorführfassung darf
        „brauswertung“ (GET /api/br-auswertung) nicht ohne echte BR-Sitzung öffnen.
     3. DESKTOP F-04: Betriebsauswahl in Anmeldung nutzt min(420px, 100%) + maxWidth: 100%.
     4. DESKTOP F-01: demo-klinik setzt einstellungen.kontobeginn = seit (Stichtag),
        sodass Zeitkonten im Januar 2027 keine künstlichen Vorjahres-Minusstunden zeigen.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Prioritaeten } from "../src/ansichten/prioritaeten.jsx";
import { Anmeldung } from "../src/ansichten/anmeldung.jsx";
import { ansichtErlaubt } from "../src/app/navigation.js";
import { demoKlinikBestand, demoKlinikMandant, DEMO_KLINIK_STICHTAG } from "../server/lib/demo-klinik.mjs";
import { zeitkontenZeilen, zeitkontenSumme } from "../src/lib/zeitkonten.js";

const aktStub = new Proxy({}, { get: () => () => {} });

describe("W12-FIX-DESKTOP-UX", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-30T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("APP-P2-1: klinik/betriebsrat zeigt bei Unterbesetzung keinen „Der Plan trägt.“- oder „keine Lücken“-Widerspruch", () => {
    const m = demoKlinikMandant({ stichtag: "2026-12-30" });
    const br = m.personen.find((p) => p.rolle === "betriebsrat");
    const sitzBR = { rolle: "kunde", zugangRolle: "betriebsrat", mandant: m, person: br };
    const html1 = renderToStaticMarkup(h(Prioritaeten, { sitz: sitzBR, akt: aktStub, gehZu: () => {}, oeffneTag: () => {} }));

    expect(html1).toContain("Unterbesetzt");
    expect(html1).not.toContain("Nichts braucht heute deine Aufmerksamkeit. Der Plan trägt.");
    expect(html1).not.toContain("keine Lücken");
    expect(html1).toContain("Heute ist 1 Platz unbesetzt.");
    expect(html1).toContain("Nichts direkt zu bearbeiten");

    // 2 Plätze offen (wie im Live-Befund; neues Mandanten-Objekt wegen Cache)
    const m2 = { ...m, dienstarten: m.dienstarten.map((d) => (d.id === "N" ? { ...d, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } } : d)) };
    const html2 = renderToStaticMarkup(h(Prioritaeten, { sitz: { ...sitzBR, mandant: m2 }, akt: aktStub, gehZu: () => {}, oeffneTag: () => {} }));
    expect(html2).toContain("2 Plätze offen");
    expect(html2).not.toContain("Der Plan trägt.");
    expect(html2).toContain("Heute sind 2 Plätze unbesetzt.");

    // Gegenprobe: ohne Lücken bleibt die ruhige Aussage erhalten
    const mRuhig = { ...m, dienstarten: m.dienstarten.map((d) => ({ ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } })) };
    const htmlRuhig = renderToStaticMarkup(h(Prioritaeten, { sitz: { ...sitzBR, mandant: mRuhig }, akt: aktStub, gehZu: () => {}, oeffneTag: () => {} }));
    expect(htmlRuhig).toContain("Nichts braucht heute deine Aufmerksamkeit. Der Plan trägt.");
    expect(htmlRuhig).toContain("Alles im Lauf");
  });

  it("APP-P2-2: BR:audit.view erfordert bei gesetzter zugangRolle auch die echte Server-Rolle betriebsrat", () => {
    const m = demoKlinikMandant({ stichtag: DEMO_KLINIK_STICHTAG });
    const br = m.personen.find((p) => p.rolle === "betriebsrat");
    expect(ansichtErlaubt({ rolle: "kunde", zugangRolle: "betriebsrat", mandant: m, person: br }, "BR:audit.view")).toBe(true);
    expect(ansichtErlaubt({ rolle: "kunde", zugangRolle: "leitung", mandant: m, person: br }, "BR:audit.view")).toBe(false);
    expect(ansichtErlaubt({ rolle: "kunde", zugangRolle: "kunde", mandant: m, person: br }, "BR:audit.view")).toBe(false);
    expect(ansichtErlaubt({ rolle: "kunde", mandant: m, person: br }, "BR:audit.view")).toBe(true);
  });

  it("DESKTOP F-04: Betriebsauswahl in Anmeldung verwendet min(420px, 100%) mit maxWidth: 100%", () => {
    const db = demoKlinikBestand({ stichtag: DEMO_KLINIK_STICHTAG });
    const html = renderToStaticMarkup(h(Anmeldung, { db, onLogin: () => {} }));
    expect(html).toContain('aria-label="Betrieb auswählen"');
    expect(html).toContain("width:min(420px, 100%)");
    expect(html).toContain("max-width:100%");
    expect(html).toContain("Demo-Klinik Beispielstadt (Synthetisch)");
  });

  it("DESKTOP F-01: demo-klinik setzt einstellungen.kontobeginn auf den Stichtag und vermeidet −1.940 h Vorjahressaldo", () => {
    const m = demoKlinikMandant({ stichtag: DEMO_KLINIK_STICHTAG });
    expect(m.einstellungen.kontobeginn).toBe(DEMO_KLINIK_STICHTAG);
    expect(m.einstellungen.kontobeginn).toBe(m.seit);

    const ol = m.personen.find((p) => p.rolle === "leitung");
    const sitzOL = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: ol };
    const zeilen = zeitkontenZeilen(sitzOL, m, "2027-01");
    const summe = zeitkontenSumme(zeilen);
    expect(summe.personen).toBe(10);
    expect(summe.unter).toBe(0);
    expect(zeilen.every((z) => z.konto > -40)).toBe(true);
  });
});
