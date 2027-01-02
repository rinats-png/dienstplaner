/* D-01 Vorschlag A: Die Anwendung zeigt nur die in src/rechtstexte-anzeige.js freigegebenen Rechtstexte.
   Die Prüfung ist unabhängig von der gewählten Liste: Wird ein Text wieder freigegeben, bleibt sie grün. */
import agbQuelle from "../rechtliches/agb.md?raw";
import avvQuelle from "../rechtliches/auftragsverarbeitung.md?raw";
import vvzQuelle from "../rechtliches/verarbeitungsverzeichnis.md?raw";
const original = t => ({ agb:agbQuelle, avv:avvQuelle, vvz:vvzQuelle }[t.id] ?? t.text);
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { ALLE_RECHTSTEXTE, RECHTSTEXTE, RECHTSTEXTE_ZURUECKGEHALTEN, Rechtliches, RechtLeiste, RechtFenster, Rechtstext,
  hatPlatzhalter, oeffentlicherRechtstext } from "../src/rechtstexte.jsx";
import { KI_DATENSCHUTZ_HINWEIS, KI_DATENSCHUTZ_HINWEIS_VERSION } from "../src/lib/ki-datenschutz-hinweis.js";

/* Eine Zeile, die nur im jeweiligen Text vorkommt: die erste Abschnittsüberschrift (## …). */
const ueberschrift = (t) => /^##\s+(.+)$/m.exec(original(t))[1];

describe("Rechtstexte: Anzeigeliste", () => {
  it("die Liste nennt nur bekannte Kennungen, jede höchstens einmal; Impressum bleibt angezeigt (§ 5 DDG)", () => {
    const ids = ALLE_RECHTSTEXTE.map((t) => t.id);
    for (const id of RECHTSTEXTE_ANGEZEIGT) expect(ids, id).toContain(id);
    expect(new Set(RECHTSTEXTE_ANGEZEIGT).size).toBe(RECHTSTEXTE_ANGEZEIGT.length);
    expect(RECHTSTEXTE_ANGEZEIGT).toContain("impressum");
  });

  it("angezeigt und zurückgehalten ergeben zusammen alle Texte, in der ursprünglichen Reihenfolge", () => {
    expect(RECHTSTEXTE.map((t) => t.id)).toEqual(ALLE_RECHTSTEXTE.map((t) => t.id).filter((id) => RECHTSTEXTE_ANGEZEIGT.includes(id)));
    expect([...RECHTSTEXTE, ...RECHTSTEXTE_ZURUECKGEHALTEN].length).toBe(ALLE_RECHTSTEXTE.length);
  });

  it("kein zurückgehaltener Text erscheint in Leiste, Fenster, Anwendungsansicht oder per Kennung", () => {
    const flaechen = [
      renderToStaticMarkup(h(RechtLeiste, { onOeffnen() {} })),
      renderToStaticMarkup(h(Rechtliches, { flaeche: true })),
      renderToStaticMarkup(h(Rechtliches, {})),
      ...ALLE_RECHTSTEXTE.map((t) => renderToStaticMarkup(h(RechtFenster, { start: t.id, onClose() {} }))),
      ...ALLE_RECHTSTEXTE.map((t) => renderToStaticMarkup(h(Rechtstext, { id: t.id }))),
    ].join("\n");
    for (const t of RECHTSTEXTE_ZURUECKGEHALTEN) {
      expect(flaechen, t.id).not.toContain(ueberschrift(t));
      expect(flaechen, t.id).not.toContain(t.kurz);
    }
    for (const t of RECHTSTEXTE) expect(flaechen, t.id).toContain(t.titel);
  });

  it("die Anwendung sagt, welche Texte zurückgehalten sind (nicht stillschweigend weggelassen)", () => {
    const app = renderToStaticMarkup(h(Rechtliches, { flaeche: true }));
    const fenster = renderToStaticMarkup(h(Rechtliches, {}));
    for (const t of RECHTSTEXTE_ZURUECKGEHALTEN) {
      expect(app, t.id).toContain(t.titel);
      expect(fenster, t.id).toContain(t.titel);
    }
    if (RECHTSTEXTE_ZURUECKGEHALTEN.length) expect(app).toContain("bis zur rechtlichen Prüfung hier nicht angezeigt");
    else expect(app).not.toContain("bis zur rechtlichen Prüfung hier nicht angezeigt");
  });

  it('bei zurückgehaltener oder unbekannter start-Kennung trägt der Rückfalltext aria-current="page"', () => {
    const startId = RECHTSTEXTE_ZURUECKGEHALTEN.length ? RECHTSTEXTE_ZURUECKGEHALTEN[0].id : "unbekannt";
    for (const props of [{ start: startId }, { start: startId, flaeche: true }]) {
      const html = renderToStaticMarkup(h(Rechtliches, props));
      const aktuell = [...html.matchAll(/<button[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/button>/g)];
      expect(aktuell, JSON.stringify(props)).toHaveLength(1);
      expect(aktuell[0][1], JSON.stringify(props)).toContain(RECHTSTEXTE[0].titel);
      expect(html, JSON.stringify(props)).toContain(ueberschrift(RECHTSTEXTE[0]));
    }
    const fenster = renderToStaticMarkup(h(RechtFenster, { start: startId, onClose() {} }));
    expect([...fenster.matchAll(/aria-current="page"/g)]).toHaveLength(1);
  });

  it("öffentliches Impressum entfernt interne Prüfliste und B-02, behält Entwurf-Warnung und Status: ENTWURF", () => {
    const flaechen = [
      renderToStaticMarkup(h(Rechtstext, { id: "impressum" })),
      renderToStaticMarkup(h(Rechtliches, { start: "impressum" })),
      renderToStaticMarkup(h(Rechtliches, { start: "impressum", flaeche: true })),
      renderToStaticMarkup(h(RechtFenster, { start: "impressum", onClose() {} })),
    ];
    for (const html of flaechen) {
      expect(html).not.toContain("Prüfliste vor Veröffentlichung");
      expect(html).not.toContain("B-02");
      expect(html).not.toContain("RECHTSTEXTE-PRUEFPUNKTE.md");
      expect(html).not.toContain("PLATZHALTER.md");
      expect(html).toContain('role="note"');
      expect(html).toContain("Entwurf — öffentlich einsehbar, nicht rechtlich geprüft.");
      expect(html).toContain("Status: ENTWURF");
    }
    const roh = ALLE_RECHTSTEXTE.find((t) => t.id === "impressum").text;
    expect(hatPlatzhalter(roh)).toBe(true);
    expect(roh).toContain("Prüfliste vor Veröffentlichung");
    expect(roh).toContain("B-02");

    const synthese = [
      "# Probe",
      "Status: ENTWURF",
      "## Abschnitt A",
      "Inhalt A",
      "## Prüfliste vor Veröffentlichung",
      "- Intern (B-02)",
      "- [ZU_KLAEREN: offen]",
      "## Abschnitt B",
      "Inhalt B",
    ].join("\n");
    const gefiltert = oeffentlicherRechtstext(synthese);
    expect(gefiltert).toContain("Abschnitt A");
    expect(gefiltert).toContain("Abschnitt B");
    expect(gefiltert).not.toContain("Prüfliste vor Veröffentlichung");
    expect(gefiltert).not.toContain("B-02");
    expect(gefiltert).not.toContain("ZU_KLAEREN");
    expect(hatPlatzhalter(synthese)).toBe(true);
  });

  it("öffentliches Impressum entfernt interne Repo-Dateiverweise (rechtsquellen.md, website/build.py) idempotent ohne Entwurf-Status zu verbergen", () => {
    const impressumMd = ALLE_RECHTSTEXTE.find((t) => t.id === "impressum").text;
    const einmal = oeffentlicherRechtstext(impressumMd, "impressum");
    const zweimal = oeffentlicherRechtstext(einmal, "impressum");
    expect(einmal).not.toContain("rechtsquellen.md");
    expect(einmal).not.toContain("website/build.py");
    expect(einmal).toContain("gegengeprüft).");
    expect(einmal).toContain("entsprechen dem Website-Impressum.");
    expect(einmal).toContain("Status: ENTWURF");
    expect(zweimal).toBe(einmal);
    expect(oeffentlicherRechtstext(impressumMd)).toBe(einmal);
    expect(hatPlatzhalter(impressumMd)).toBe(true);
    expect(impressumMd).toContain("rechtsquellen.md");
    expect(impressumMd).toContain("website/build.py");

    const html = renderToStaticMarkup(h(Rechtstext, { id: "impressum" }));
    expect(html).not.toContain("rechtsquellen.md");
    expect(html).not.toContain("website/build.py");
    expect(html).toContain("Status: ENTWURF");
  });

  it("KI-Datenschutzhinweis (Gemini Developer API, Paid Services) ist tief eingefroren, konsistent und wird in datenschutz/agb/avv idempotent angeglichen", () => {
    expect(KI_DATENSCHUTZ_HINWEIS_VERSION).toBe("2026-12-28-gemini-v1");
    expect(Object.isFrozen(KI_DATENSCHUTZ_HINWEIS)).toBe(true);
    expect(Object.isFrozen(KI_DATENSCHUTZ_HINWEIS.forbiddenData)).toBe(true);
    expect(Object.isFrozen(KI_DATENSCHUTZ_HINWEIS.links)).toBe(true);
    expect(Object.isFrozen(KI_DATENSCHUTZ_HINWEIS.volltextPunkte)).toBe(true);
    expect(KI_DATENSCHUTZ_HINWEIS.version).toBe(KI_DATENSCHUTZ_HINWEIS_VERSION);
    expect(KI_DATENSCHUTZ_HINWEIS.provider).toContain("Google Cloud EMEA Limited");
    expect(KI_DATENSCHUTZ_HINWEIS.provider).toContain("Google LLC");
    expect(KI_DATENSCHUTZ_HINWEIS.provider).toContain("Gemini Developer API");
    expect(KI_DATENSCHUTZ_HINWEIS.abuseMonitoringDays).toBe(55);
    expect(KI_DATENSCHUTZ_HINWEIS.optionalLogging).toBe("ausgeschaltet (bei Aktivierung 7/14/28/55 Tage wählbar)");
    expect(KI_DATENSCHUTZ_HINWEIS.zeroTraining).toBe(true);
    expect(KI_DATENSCHUTZ_HINWEIS.zdrClaim).toBe(false);
    expect(KI_DATENSCHUTZ_HINWEIS.euOnlyClaim).toBe(false);
    expect(KI_DATENSCHUTZ_HINWEIS.pseudonymizationDefault).toBe(false);
    expect(KI_DATENSCHUTZ_HINWEIS.kurztext).toContain("Klarnamen nur bei erfüllten Schutzbedingungen");
    expect(KI_DATENSCHUTZ_HINWEIS.kurztext).toContain("7-Tage-Löschfrist");
    expect(KI_DATENSCHUTZ_HINWEIS.kurztext).toContain("Interactions-API-Speicherung aus");
    expect(KI_DATENSCHUTZ_HINWEIS.kurztext).not.toContain("standardmäßige Pseudonymisierung");
    expect(KI_DATENSCHUTZ_HINWEIS.forbiddenData).toEqual(["Gesundheitsdaten", "Diagnosen", "Patientendaten", "Bankdaten"]);
    expect(KI_DATENSCHUTZ_HINWEIS.links.googleDpa).toBe("https://business.safety.google/processorterms/");
    expect(KI_DATENSCHUTZ_HINWEIS.kurztext).toContain("55 Tage");
    expect(KI_DATENSCHUTZ_HINWEIS.zustimmungText).toContain(KI_DATENSCHUTZ_HINWEIS_VERSION);
    expect(KI_DATENSCHUTZ_HINWEIS.volltextPunkte.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(KI_DATENSCHUTZ_HINWEIS)).not.toMatch(/[✓✕]/);

    const dsHtml = renderToStaticMarkup(h(Rechtstext, { id: "datenschutz" }));
    expect(dsHtml).toContain("Google Ireland Limited");
    expect(dsHtml).toContain("Google LLC");
    expect(dsHtml).toContain("Gemini Developer API");
    expect(dsHtml).toContain("55 Tage");
    /* OP-09: datenschutz.md beschreibt den tatsächlichen Paid-Services-Stand ohne 7-Tage-Löschzusage. */
    expect(dsHtml).toMatch(/Interactions API bleibt aus/i);
    expect(dsHtml).toMatch(/bis zu 55 Tage aufbewahren/i);
    expect(dsHtml).toMatch(/nicht für allgemeines Modelltraining/i);
    expect(dsHtml).toMatch(/ausschließliche Verarbeitung im EWR ist nicht zugesichert/i);
    expect(dsHtml).toMatch(/Google-Auftragsverarbeitungszusatz/i);
    expect(dsHtml).not.toContain("Höchstspeicherfrist von 7 Tagen (bevorzugt Zero Data Retention mit 0 Tagen)");
    expect(dsHtml).not.toContain("Tag-6-Erinnerung und Tag-7-Auto-Pause");

    for (const id of ["datenschutz", "agb", "avv"]) {
      const roh = original(ALLE_RECHTSTEXTE.find((t) => t.id === id));
      const einmal = oeffentlicherRechtstext(roh, id);
      const zweimal = oeffentlicherRechtstext(einmal, id);
      expect(zweimal, `${id} idempotent`).toBe(einmal);
      expect(einmal, `${id} nennt Google Gemini`).toContain("Gemini Developer API");
      expect(einmal, `${id} nennt 55 Tage`).toContain("55 Tage");
      expect(einmal, `${id} ohne 7-Tage-ZDR-Alttext`).not.toContain("bevorzugt Zero Data Retention mit 0 Tagen");
      expect(einmal, `${id} ohne Anthropic-Laufzeitzeile`).not.toContain("KI-Anbieter (Anthropic direkt oder über Cloud-Plattform)");
      expect(einmal, `${id} ohne Tag-7-Auto-Pause`).not.toContain("Tag-7-Auto-Pause");
    }
  });
});
