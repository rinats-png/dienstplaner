/* ==========================================================================
   W56 — Opus-Review von w56/module (db4d7772): Befunde 1–6

   (3) Datenschutz: Der Löschlauf nahm die Standort-Ergebnisse nur auf der obersten Ebene des Stempels heraus;
       am zweiten Stempelpaar (abschnitt2) überlebten geoStart/geoEnde/ortStart/… . Jetzt auch dort — und eine
       alte Kopie bringt sie weder zurück noch wird sie deswegen abgewiesen (wie A1).
   (4) Die Parametermaske des Wachbuchs (W5-b) war gebaut, aber nirgends eingehängt.
   (1) Ein langes zweites Stempelpaar wurde ungeprüft bestätigt (keine LANGER_DIENST-Grenze, keine Hinweise).
   (2) Ruhezeit (§ 5) im Ist rechnete ab dem Ende des ersten Abschnitts.
   (5) Die Korrektur nahm `zweiterAbschnitt` ohne Modul- und Geteilt-Prüfung an.
   (6) Nachtarbeit (§ 6): nachtMinuten/nachtAnteil ohne zweiten Abschnitt.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { raeumen, vorschau, STANDORT_FELDER } from "../server/lib/aufbewahrung.mjs";
import { stempelWiderspruch, stempelSichern } from "../server/lib/stempelintegritaet.mjs";

const HEUTE_ISO = "2026-11-03";
const ALT = "a1|2026-06-01";
const geo = () => ({ geoStart: { urteil: "innerhalb" }, geoEnde: { urteil: "innerhalb" }, ortStart: "Station", ortEnde: "Station",
  innerhalbStart: true, innerhalbEnde: true, geprueftStart: true, geprueftEnde: true });
const mitStandort = () => ({ start: "06:00", startAm: "x", ende: "10:00", endeAm: "y", ...geo(),
  abschnitt2: { start: "15:00", startAm: "x2", ende: "19:00", endeAm: "y2", ...geo() } });
const ohne = (e) => { const r = { ...e }; for (const f of STANDORT_FELDER) delete r[f]; return r; };
const ohneBeide = (e) => ({ ...ohne(e), abschnitt2: ohne(e.abschnitt2) });

describe("(3) Löschlauf: Standort-Ergebnisse auch am zweiten Stempelpaar", () => {
  it("raeumen nimmt sie oben und in abschnitt2 heraus; Zeiten bleiben", () => {
    const m = { id: "m1", personen: [{ id: "a1" }], aufbewahrung: {}, einstempeln: { [ALT]: mitStandort() }, erfassung: {} };
    const r = raeumen(m, HEUTE_ISO).mandant.einstempeln[ALT];
    expect(r).toBeTruthy();
    for (const f of STANDORT_FELDER) {
      expect(r, f).not.toHaveProperty(f);
      expect(r.abschnitt2, `abschnitt2.${f}`).not.toHaveProperty(f);
    }
    expect(r).toMatchObject({ start: "06:00", ende: "10:00", abschnitt2: { start: "15:00", ende: "19:00", startAm: "x2" } });
  });
  it("nur abschnitt2 trägt noch Standort: wird gezählt (Vorschau) und geräumt", () => {
    const e = { ...ohne(mitStandort()), abschnitt2: mitStandort().abschnitt2 };
    const m = { id: "m1", personen: [{ id: "a1" }], aufbewahrung: {}, einstempeln: { [ALT]: e }, erfassung: {} };
    const r = raeumen(m, HEUTE_ISO).mandant.einstempeln[ALT];
    for (const f of STANDORT_FELDER) expect(r.abschnitt2, f).not.toHaveProperty(f);
    expect(vorschau(m, HEUTE_ISO).standort).toBe(1);
    expect(vorschau({ ...m, einstempeln: { [ALT]: ohneBeide(mitStandort()) } }, HEUTE_ISO).standort).toBe(0);
  });
  it("eine alte Kopie mit Standort im zweiten Paar wird nicht abgewiesen und schreibt nichts zurück; anderes bleibt unveränderlich", () => {
    const gespeichert = { id: "m1", einstempeln: { [ALT]: ohneBeide(mitStandort()) }, erfassung: {} };
    const kopie = { id: "m1", einstempeln: { [ALT]: mitStandort() }, erfassung: {} };
    expect(stempelWiderspruch(gespeichert, kopie, { heute: HEUTE_ISO })).toBeNull();
    const fremd = { id: "m1", einstempeln: { [ALT]: { ...mitStandort(), abschnitt2: { ...mitStandort().abschnitt2, ende: "20:00" } } } };
    expect(stempelWiderspruch(gespeichert, fremd, { heute: HEUTE_ISO })).toMatchObject({ schluessel: ALT });
    for (const unveraendert of [undefined, new Set()]) {
      const r = stempelSichern(gespeichert, kopie, { ...kopie }, { heute: HEUTE_ISO, ...(unveraendert ? { unveraendert } : {}) }).mandant;
      for (const f of STANDORT_FELDER) expect(r.einstempeln[ALT].abschnitt2, f).not.toHaveProperty(f);
    }
  });
});

/* (4) Die Parametermaske des Wachbuchs hängt in der Oberfläche des Wachbuchs (src/module/index.js). */
describe("(4) Wachbuch: Moduleinstellungen in der Oberfläche eingehängt", () => {
  const MB = { grundlage: "Betriebsvereinbarung Wachbuch 2026", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
  const wb = (an = true) => ({ id: "m1", pakete: ["sicherheit"], einheiten: [{ id: "e1", name: "Objekt Nord" }], personen: [],
    objekte: [{ id: "o1", name: "Lager Nord", einheitId: "e1" }], wachbuch: {},
    einstellungen: { branchenmodule: { wachbuch: { an, mitbestimmung: MB, parameter: { kontrollIntervallMinuten: 45 } } } } });
  const k = (darf, m = wb()) => ({ m, darf: (x) => darf.includes(x), akt: { branchenmoduleSetzen: () => {} }, datum: "2026-11-03",
    heute: "2026-11-03", wachbuchZugriff: "voll" });
  const wachbuch = () => MODUL_OBERFLAECHEN.find((x) => x.modul === "wachbuch");
  it("Leitung (org.edit): Eingabe des Kontrollintervalls mit dem gespeicherten Wert", () => {
    const html = renderToStaticMarkup(wachbuch().ansicht(k(["org.edit"])));
    expect(html).toContain('aria-label="Moduleinstellungen"');
    expect(html).toContain('value="45"');
    expect(html).toContain("Einstellungen speichern");
  });
  it("andere Rolle: nur lesen; Modul aus: keine Eingabe", () => {
    const lesen = renderToStaticMarkup(wachbuch().ansicht(k(["plan.edit"])));
    expect(lesen).toContain("Moduleinstellungen (nur lesen)");
    expect(lesen).not.toContain("Einstellungen speichern");
    expect(renderToStaticMarkup(wachbuch().ansicht(k(["org.edit"], wb(false))))).not.toContain("Einstellungen speichern");
  });
});
