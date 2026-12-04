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
import { stempelWiderspruch, stempelSichern, korrekturAnhaengen } from "../server/lib/stempelintegritaet.mjs";
import { ruhezeitStunden } from "../server/lib/regelwerk.mjs";
import { nachtMinuten, nachtAnteil, istNachtdienst } from "../server/lib/schutzpruefung.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { zuschlagTagAddieren } from "../server/lib/isteinfrieren.mjs";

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

/* --- (2) Ruhezeit, (6) Nachtarbeit, (5) Korrektur: Einheit (Nr. 1 durch den Handler: w56-d2-stempeln-abschnitte.test.js) --- */
const TAG = "2026-11-03", MORGEN = "2026-11-04";
const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const GETEILT_IST = { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const klinik = ({ modul = true, dienst = "G", erfassung = {}, einstempeln = {} } = {}) => ({ id: "m1", pakete: modul ? ["klinik"] : [],
  einheiten: [{ id: "e1" }], dienstarten: [GET, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [{ id: "a1", vorname: "V", nachname: "a1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
  einstellungen: { ruhezeit: 11, ...(modul ? { branchenmodule: { geteilterdienst: { an: true } } } : {}) },
  abweichungen: { [`a1|${TAG}`]: dienst }, abwesenheiten: [], erfassung, einstempeln });

describe("(2) Ruhezeit (§ 5) ab dem Ende des letzten Abschnitts", () => {
  it("ruhezeitStunden: 06–10 + 17–22, Folgetag 07:00 → 9 h (vorher 21 h); ohne zweiten Abschnitt unverändert", () => {
    expect(ruhezeitStunden(TAG, GETEILT_IST, { start: "07:00", ende: "15:00" })).toBe(9);
    expect(ruhezeitStunden(TAG, { start: "06:00", ende: "10:00" }, { start: "07:00", ende: "15:00" })).toBe(21);
    /* zweiter Abschnitt über Mitternacht: 22–02, Folgetag 07:00 → 5 h */
    expect(ruhezeitStunden(TAG, { start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "22:00", ende: "02:00" } }, { start: "07:00", ende: "15:00" })).toBe(5);
  });
  it("regelHinweise: Folgetag 07:00 nach bestätigtem geteiltem Vortag → RUHEZEIT; und vom geteilten Tag zum Folgetag", () => {
    const m = klinik({ erfassung: { [`a1|${TAG}`]: { ...GETEILT_IST, bestaetigt: true } } });
    expect(regelHinweise(m, "a1", MORGEN, { start: "07:00", ende: "15:00", pause: 30 }).map((x) => x.code)).toContain("RUHEZEIT");
    const m2 = klinik({ erfassung: { [`a1|${MORGEN}`]: { start: "07:00", ende: "15:00", bestaetigt: true } } });
    expect(regelHinweise(m2, "a1", TAG, { ...GETEILT_IST, pause: 0 }).map((x) => x.code)).toContain("RUHEZEIT");
    expect(regelHinweise(m2, "a1", TAG, { start: "06:00", ende: "10:00", pause: 0 }).map((x) => x.code)).not.toContain("RUHEZEIT");
  });
  it("regelHinweise: § 3 zählt beide Abschnitte (06–10 + 10:30–05:30 = 23 h), die Lücke ab 15 min ist Pause (§ 4)", () => {
    const m = klinik();
    const lang = regelHinweise(m, "a1", TAG, { start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "10:30", ende: "05:30" } });
    expect(lang.map((x) => x.code)).toContain("TAGESGRENZE");
    expect(lang.find((x) => x.code === "TAGESGRENZE").text).toMatch(/^23 h netto/);
    /* 4 h + 5 h = 9 h Arbeit, Lücke 7 h: genügt als Ruhepause — kein PAUSE-Hinweis; ein Paar 06–15 ohne Pause schon. */
    expect(regelHinweise(m, "a1", TAG, { ...GETEILT_IST, pause: 0 }).map((x) => x.code)).not.toContain("PAUSE");
    expect(regelHinweise(m, "a1", TAG, { start: "06:00", ende: "15:00", pause: 0 }).map((x) => x.code)).toContain("PAUSE");
  });
});

describe("(6) Nachtarbeit (§ 6): der zweite Abschnitt zählt mit", () => {
  const NACHT2 = { start: "18:00", ende: "20:00", zweiterAbschnitt: { start: "23:00", ende: "03:00" } };
  it("nachtMinuten, nachtAnteil, istNachtdienst", () => {
    expect(nachtMinuten(NACHT2)).toBe(240);
    expect(nachtAnteil(NACHT2)).toBe(4);
    expect(istNachtdienst(NACHT2)).toBe(true);
    expect(nachtMinuten({ start: "18:00", ende: "20:00" })).toBe(0);
    expect(nachtAnteil({ start: "22:00", ende: "06:00" })).toBe(7);
  });
  it("Zuschläge zählen den zweiten Abschnitt weiter genau einmal; der Altstand (vor D-1b) ohne ihn", () => {
    const m = { einstellungen: {}, feiertage: [] };
    const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    zuschlagTagAddieren(m, { id: "a1" }, TAG, { id: "N", ...NACHT2, pause: 0 }, r);
    expect(r.nacht).toBe(4);
    const alt = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    zuschlagTagAddieren(m, { id: "a1" }, TAG, { id: "N", ...NACHT2, pause: 0 }, alt, 3);
    expect(alt.nacht).toBe(0);
  });
});

describe("(5) Korrektur: zweiter Abschnitt nur bei wirkendem Modul und geteiltem Plandienst", () => {
  const LT = { personId: "l1", name: "Leitung", rolle: "leitung" };
  const JETZT = new Date("2026-11-05T08:00:00Z");
  const k = (extra) => ({ personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: "Zeiten mit der Person geklärt", ...extra });
  const mit = (o) => klinik({ ...o, einstempeln: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00" } },
    erfassung: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", bestaetigt: false, grund: "LANGER_DIENST: x" } } });
  const Z = { start: "17:00", ende: "22:00" };
  it("Modul an, geteilter Dienst geplant: angenommen", () => {
    expect(korrekturAnhaengen(mit({}), k({ zweiterAbschnitt: Z }), LT, JETZT, "k1").erfassung.zweiterAbschnitt).toEqual(Z);
  });
  it("Modul aus oder kein geteilter Dienst: 422; null (entfernen) bleibt möglich", () => {
    for (const m of [mit({ modul: false }), mit({ dienst: "F" })]) {
      const r = korrekturAnhaengen(m, k({ zweiterAbschnitt: Z }), LT, JETZT, "k2");
      expect(r.status).toBe(422);
      expect(r.grund).toMatch(/geteilten Dienst/);
      expect(korrekturAnhaengen(m, k({ zweiterAbschnitt: null }), LT, JETZT, "k3").erfassung).toBeTruthy();
    }
  });
  it("ein schon gespeicherter zweiter Abschnitt bleibt, auch nach dem Abschalten (nie still verworfen); ändern nicht", () => {
    const m = mit({ modul: false });
    m.erfassung[`a1|${TAG}`].zweiterAbschnitt = Z;
    expect(korrekturAnhaengen(m, k({}), LT, JETZT, "k4").erfassung.zweiterAbschnitt).toEqual(Z);
    expect(korrekturAnhaengen(m, k({ zweiterAbschnitt: Z }), LT, JETZT, "k5").erfassung.zweiterAbschnitt).toEqual(Z);
    expect(korrekturAnhaengen(m, k({ zweiterAbschnitt: { start: "17:00", ende: "23:00" } }), LT, JETZT, "k6").status).toBe(422);
  });
  it("die Hinweise der Korrektur rechnen mit beiden Abschnitten (§ 3)", () => {
    const r = korrekturAnhaengen(mit({}), k({ zweiterAbschnitt: { start: "10:30", ende: "05:30" } }), LT, JETZT, "k7");
    expect(r.hinweise.map((x) => x.code)).toContain("TAGESGRENZE");
  });
});
