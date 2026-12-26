/* App-Rechner ohne Zusagen (Koordinator 03.12.2026): Website und App widersprechen sich nicht. Vor der Rechtsfreigabe von
   Vertrag und AGB nennt der öffentliche Rechner der App (src/main.jsx, Preise) keine Gratis-Zugänge, keine Kündigungsfrist,
   keine Einrichtungsgebühr, keine Export- und keine Testzeit-Zusage — dieselben Muster wie der Website-Wächter
   (pruefungen/website-quelle.test.js, CP-717-C2). Die Mutationsprobe zeigt, dass jede alte Zusage wieder auffiele. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const MAIN = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const abschnitt = (text) => {
  const a = text.indexOf("function Preise(");
  const b = text.indexOf("function SelbstStarten(");
  return text.slice(a, b);
};
/** Grob sichtbarer Text: JSX-Zeilenumbrüche gefaltet. */
const flach = (t) => t.replace(/\s+/g, " ");

const MUSTER = [
  ["Rückrufzusage", /[Bb]evorzugte[rn]?\s+Rückruf/],
  ["Testzeit", /\d+\s+Tage\s+testen|Testphase\s+läuft\s+\d+\s+Tage/],
  ["Kündigungsfrist", /monatlich\s+kündbar|keine\s+Mindestlaufzeit|ohne\s+Kündigungsfrist/i],
  ["kostenlose Einrichtung", /[Kk]eine\s+Einrichtungsgebühr|Einrichtung[^.]{0,30}kostenlos/],
  ["Datenmitnahme gratis", /ohne\s+Zusatzkosten|in\s+jeder\s+Stufe\s+enthalten|ohne\s+Gebühr/],
  ["Gratis-Zugänge", /unbegrenzt\s+und\s+(?:immer\s+)?kostenfrei|[Ww]er\s+geplant\s+wird,\s+kostet\s+nichts|Betriebsrat\s+(?:kosten|zahlt)\s+nichts|ist\s+kostenfrei/],
  ["Export-Zusage", /[Dd]atenmitnahme\s+jederzeit|[Vv]ollständige[rn]?\s+Export/],
  ["Preiszusage für die Zukunft", /nie\s+mehr/i],
  ["kostenlos", /kostenlos/i],
];
/* „Kostenlos“ nur am Testbetrieb (Koordinator 03.12., W14 M-3): die Zeilen unter „Betrieb anlegen“ (Selbststart) und
   „Selbst starten“ (Einstieg) beschreiben den laufenden Testbetrieb — ohne Zahlungsdaten, Dauer aus TESTTAGE (P-6). */
const AUSNAHMEN = [
  ["kostenlos", "Kostenlos · Keine Zahlungsdaten · {TESTTAGE} Tage Testzeitraum", "Selbststart: laufender Testbetrieb (P-6)"],
  ["kostenlos", "Kostenlos · {TESTTAGE} Tage Testzeitraum", "Einstieg: laufender Testbetrieb (P-6)"],
];
const ohneAusnahmen = (text) => AUSNAHMEN.reduce((t, [, stelle]) => t.split(stelle).join(" "), flach(text));
const zusagen = (text) => MUSTER.filter(([, re]) => re.test(ohneAusnahmen(text))).map(([was]) => was);

describe("App-Rechner: keine Zusagen vor der Rechtsfreigabe (CP-717-C2)", () => {
  it("die ganze main.jsx enthält keine Zusage (Ausnahmen nur am Testbetrieb, je genau einmal)", () => {
    expect(zusagen(abschnitt(MAIN)).length).toBe(0);
    expect(zusagen(MAIN)).toEqual([]);
    for (const [, stelle, grund] of AUSNAHMEN) expect(flach(MAIN).split(stelle).length - 1, grund).toBe(1);
    expect(flach(abschnitt(MAIN))).toContain("Vertragsbedingungen nach Vereinbarung");
  });

  /* W14 M-2: jeder Betrag im Rechner trägt die Kennzeichnung aus der Quelle. Sentinel: die Liste der Beträge ist
     vollständig (jedes „€“ im Abschnitt gehört zu einem Eintrag), und hinter jedem steht <Kennz t={K.…} />. */
  const BETRAEGE = [
    ["Paketauswahl", "+{p.aufpreis} €", "K.paket(p.id)"],
    ["Grundgebühr", "{eur(passend.stufe.grund)}", "K.tarife"],
    ["Zusatzplaner", "{eur(passend.summePlaner)}", "K.zusatzPlaner"],
    ["Standortzuschläge", "{eur(passend.zuschlaege.summe)}", "K.standortStaffel"],
    ["Paketzeile", "{eur(p.aufpreis)}", "K.paket(p.id)"],
    ["enthaltenes Paket", "0,00 €", "K.paket(p.id)"],
    ["Summe", "<Zahl wert={eur(passend.gesamt)} einheit=\"im Monat\" gross />", "S.summe", " zeile"],
    ["Tarifkarte", "<Zahl wert={a.stufe.grund + \" €\"} einheit=\"/ Monat\" />", "K.tarife"],
    ["Staffel", "{b.zuschlag ? `+${b.zuschlag} €` : \"0 €\"}", "K.standortStaffel"],
    ["Testbetrieb (Knopf)", "{K.testTage} Tage, {K.testKosten} €", "K.testbetrieb"],
  ];
  it("jeder Betrag im Rechner trägt die Kennzeichnung (Sentinel je Betrag)", () => {
    const t = abschnitt(MAIN);
    for (const [wo, betrag, k, zusatz = ""] of BETRAEGE) {
      const i = t.indexOf(betrag);
      expect(i, `${wo}: Betrag gefunden`).toBeGreaterThan(0);
      expect(t.indexOf(betrag, i + 1), `${wo}: genau einmal`).toBe(-1);
      expect(t.slice(i + betrag.length, i + betrag.length + 40), `${wo}: Kennzeichnung direkt dahinter`).toContain(`<Kennz t={${k}}${zusatz} />`);
    }
    /* Vollständigkeit: jedes € im Abschnitt außerhalb der Liste wäre ein ungekennzeichneter Betrag */
    let rest = t;
    for (const [, betrag] of BETRAEGE) rest = rest.split(betrag).join("");
    /* keine Beträge: ein Kommentar, die Formatierhilfe eur() und der Testbetriebstext der Liste (eigene Kennzeichnung) */
    for (const kein of ['„279.00 €" zwei Zeilen über einem „279,00 €"','maximumFractionDigits: 2 }) + " €"', "${K.testKosten} € —"]) {
      expect(rest.split(kein).length - 1, kein).toBe(1);
      rest = rest.split(kein).join("");
    }
    expect((rest.match(/€/g) || []).length, "Beträge ohne Eintrag in BETRAEGE").toBe(0);
    /* L2: Summe aus K.summeFuer (Pakete der Auswahl, fail-closed) */
    expect(t).toContain("{S.summeName}");
    expect(t).toContain("const S = K.summeFuer([...passend.pakete.zahlend, ...passend.pakete.frei].map((p) => p.id));");
    expect(flach(t)).toContain('`${K.testTage} Tage, ${K.testKosten} € — ohne Zahlungsdaten, ohne automatische Verlängerung.` + (K.testbetrieb ? ` ${K.testbetrieb}.` : "")');
  });
  /* Live-Prüfung W12b: der Stufenhinweis ist klein und normal gewichtet, auch am großen Staffelbetrag (19 px, 600); unter
     der Summe steht er als eigene Zeile ohne führenden Trennpunkt. Nur Klassen und Tokens aus src/v4/, kein Inline-Stil. */
  it("Kennzeichnung: Klasse mit Tokens (klein, normal), Summe als eigene Zeile ohne „·“, kein Inline-Stil", () => {
    const STIL = readFileSync(new URL("../src/v4/stil.js", import.meta.url), "utf8");
    expect(STIL).toContain(".preis-kennz{font-size:var(--v4-schrift-klein); font-weight:${V4_SCHRIFT.gewicht.normal};}");
    expect(STIL).toContain(".preis-kennz-zeile{flex-basis:100%;}");
    const k = MAIN.slice(MAIN.indexOf("function Kennz("), MAIN.indexOf("function Preise("));
    expect(k).toContain('<span className="preis-kennz preis-kennz-zeile">{t}</span>');
    expect(k).toContain('<span className="preis-kennz"> · {t}</span>');
    expect(k).not.toMatch(/style=/);
  });

  it("Testzeitraum in Selbststart und Einstieg: dieselbe Quelle, die der Server durchsetzt — kein zweites Literal", async () => {
    const { TESTTAGE } = await import("../server/lib/testbetrieb.mjs");
    const auf = await import("../server/lib/aufraeumen.mjs");
    const { testbetriebRegeln } = await import("../server/lib/preise.mjs");
    const stufen = await import("../src/stufen.js");
    expect(auf.TESTTAGE).toBe(TESTTAGE);
    expect(testbetriebRegeln().tage).toBe(TESTTAGE);
    expect(stufen.TESTTAGE).toBe(TESTTAGE);
    const prov = readFileSync(new URL("../server/lib/provisionierung.mjs", import.meta.url), "utf8");
    expect(prov).toMatch(/import \{ TESTTAGE \} from "\.\/aufraeumen\.mjs";/);
    expect(prov).toMatch(/laeuftAb = new Date\(start\.getTime\(\) \+ TESTTAGE \* TAG_MS\)/);
    expect(MAIN.split("{TESTTAGE} Tage Testzeitraum").length - 1).toBe(2);
    expect(MAIN).not.toMatch(/\b\d+ Tage Testzeitraum/);
    expect(readFileSync(new URL("../server/lib/aufraeumen.mjs", import.meta.url), "utf8")).not.toMatch(/TESTTAGE\s*=\s*\d/);
  });
  it("Mutationsprobe: jede frühere Zusage fiele auf", () => {
    const alt = ["Wer geplant wird, kostet nichts", "sind unbegrenzt und kostenfrei", "monatlich kündbar", "Keine Einrichtungsgebühr",
      "Datenmitnahme jederzeit", "30 Tage testen", "Der Betriebsrat zahlt nichts", "Kostenlos · Keine Zahlungsdaten", "ohne Gebühr, ohne Kündigungsfrist",
      "wächst, zahlt dafür nie mehr", "kostenlos"];
    for (const z of alt) expect(zusagen(z), z).not.toEqual([]);
  });
});
