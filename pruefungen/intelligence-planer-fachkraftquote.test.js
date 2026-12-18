/* ==========================================================================
   PLANER — FACHKRAFTQUOTE JE DIENSTART (Feld `fachkraftQuote`, nur mit wirkendem Modul)

   Geprüft am echten Planer-Kern (planeVorschlag, Weg „Planvorschlag“ mit sollOrientiert) mit einem synthetischen Betrieb OHNE Schichtfolge:
   1. Ohne wirkende Quote bleibt alles byteweise wie bisher: Quote ohne Modul (Paket nicht gebucht), Quote ohne gekennzeichnete Fachkraft,
      Quote an archivierter Dienstart, keine Quote — Ergebnis gleich dem Betrieb ohne das Feld.
   2. Mit wirkender Quote: Der Planer bevorzugt Fachkräfte, bis die Quote erreicht ist; kein Tag der Dienstart bleibt unter der Quote
      (fachkraftLage), ohne Quote täte es das; jede Einteilung besteht dieselbe Nachprüfung (Rang „Gesetz“ 0).
   3. Fehlt bei voller Kopfzahl nur noch die Quote, kommt nur eine Fachkraft in Frage (nie eine andere Person als Auffüllung).
   4. Das Regelwerk wird nie umgangen: Eine Fachkraft in der Ruhezeit (Nacht davor) wird nicht eingeteilt, die Stelle bleibt offen
      (`quoteFehlt`, Grund „fachkraftquote“); ebenso bei erreichter Höchstzahl (Grund „hoechstzahl“).
   5. Bericht: Der Erfüllungsbericht nimmt die offene Quote an (Konflikt Art „fachkraftquote“, Kategorie „Qualifikation“ offen), die Antwort des
      Servers (Schema) lässt `quoteFehlt` zu, die Oberfläche hat den Grund und den Text („Fachkraftquote nicht erreicht“).
   6. Übernahme: Eine Einteilung, die nur die Quote schließt, gilt als Lücke (nicht „keine-luecke“).
   Nur erfundene Daten. Aufruf: npx vitest run pruefungen/intelligence-planer-fachkraftquote.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen } from "../server/lib/engine/planer.mjs";
import { fachkraftLage, fachkraftQuoteDienste, fachkraftQuoteLuecke } from "../server/lib/engine/befunde.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { erfuellungsbericht, BERICHT_GRUENDE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { uebernahmePruefen, vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { BERICHT_STELLE_GRUND_TEXT, berichtAnzeige } from "../src/lib/planer-bericht.js";

const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const FK = ["p00", "p03", "p06", "p09"];   // Träger der Fachkraft-Qualifikation q1 (gekennzeichnet `fachkraft: true`)

/** Zwölf Personen ohne Schichtfolge; Früh-, Spät- und Nachtdienst mit Bedarf je Tag; Früh trägt die Quote. */
function betrieb({ bedarf = [2, 0, 0], quote = 0.5, pakete = ["pflege"], fk = FK, fkKennzeichen = true, mitQuote = true } = {}) {
  const m = baueLeerenBetrieb({ name: "Quotenbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: 12 }, (_, i) => {
    const id = `p${String(i).padStart(2, "0")}`;
    return { id, vorname: "Test", nachname: `Person${i}`, geburtstag: "1985-05-05", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: fk.includes(id) ? ["q1"] : [] };
  });
  m.dienstarten.forEach((d, k) => { d.mindest = { mo_do: bedarf[k], fr: bedarf[k], sa: bedarf[k], so: bedarf[k] }; });
  if (mitQuote) m.dienstarten[0].fachkraftQuote = quote;
  if (!fkKennzeichen) for (const q of m.qualifikationen) q.fachkraft = false;
  m.pakete = pakete;
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
/** Tage, an denen die Quote der Dienstart mit dem Vorschlag nicht erreicht ist (fachkraftLage der Anzeige, nicht die Rechnung des Planers). */
const unterQuote = (m, r, dienst = "F") => mitTagesdatum(HEUTE, () => {
  const s = { ...m, abweichungen: r.abweichungen };
  return TAGE.filter((d) => { const l = fachkraftLage(s, d, dienst); return l && !l.erfuellt; });
});
const fkTage = (r) => r.gesetzt.filter((g) => FK.includes(g.personId)).length;

describe("1. Ohne wirkende Quote: Ergebnis byteweise wie bisher", () => {
  const ohne = JSON.stringify(plane(betrieb({ mitQuote: false })));
  it("der Betrieb ohne Quote rechnet (Grundlage des Vergleichs) und kennt keine Quote in der Ausgabe", () => {
    const r = plane(betrieb({ mitQuote: false }));
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBeGreaterThan(30);
    expect(ohne.includes("quoteFehlt")).toBe(false);
    expect(ohne.includes("fachkraftquote")).toBe(false);
  });
  it("Quote ohne gebuchtes Paket, ohne gekennzeichnete Fachkraft, mit ungültigem Wert oder an archivierter Dienstart: unverändert", () => {
    expect(fachkraftQuoteDienste(betrieb({ pakete: [] })).size).toBe(0);
    expect(JSON.stringify(plane(betrieb({ pakete: [] })))).toBe(ohne);
    expect(JSON.stringify(plane(betrieb({ fkKennzeichen: false })))).toBe(ohne);
    expect(JSON.stringify(plane(betrieb({ quote: 7 })))).toBe(ohne);
    expect(JSON.stringify(plane(betrieb({ quote: 0 })))).toBe(ohne);
    const arch = betrieb(); arch.dienstarten[0].archiviert = true;
    const archOhne = betrieb({ mitQuote: false }); archOhne.dienstarten[0].archiviert = true;
    expect(JSON.stringify(plane(arch))).toBe(JSON.stringify(plane(archOhne)));
  });
  it("auch ohne die Option sollOrientiert (feste Höchstzahl) und mit Blöcken ändert eine nicht wirkende Quote nichts", () => {
    const a = JSON.stringify(plane(betrieb({ mitQuote: false }), { sollOrientiert: false }));
    expect(JSON.stringify(plane(betrieb({ pakete: [] }), { sollOrientiert: false }))).toBe(a);
  });
});

describe("1a. Quote durch die Qualifikationsforderung gedeckt: keine zweite Bevorzugung", () => {
  it("verlangt der Frühdienst ohnehin zwei Träger der Fachkraft-Qualifikation (Quote 50 % von 2), plant der Planer wie ohne Quote; nur der Rangvektor führt die Quote", () => {
    const mit = betrieb(), ohne = betrieb({ mitQuote: false });
    mit.dienstarten[0].mindestQual = { q1: 1 }; ohne.dienstarten[0].mindestQual = { q1: 1 };
    const a = plane(mit), b = plane(ohne);
    const { quote, ...rangMit } = a.rang;
    expect(quote).toBe(0);
    expect(JSON.stringify({ ...a, rang: rangMit })).toBe(JSON.stringify(b));
    expect(Object.keys(b.rang)).not.toContain("quote");
  });
});

describe("2. Mit wirkender Quote: Fachkräfte bevorzugt, Quote erreicht, Regelwerk gewahrt", () => {
  it("ohne Quote bleibt an vielen Tagen unter 50 Prozent Fachkräfte; mit Quote an keinem Tag", () => {
    const m0 = betrieb({ mitQuote: false });
    const r0 = plane(m0);
    /* Gegenprobe: die Quote auf den Betrieb gelegt, den der Planer ohne Quote geplant hat, ist an mehreren Tagen verfehlt. */
    expect(unterQuote(betrieb(), r0).length).toBeGreaterThan(3);
    const m = betrieb();
    expect(fachkraftQuoteDienste(m).get("F")).toEqual({ quote: 0.5, quals: ["q1"] });
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(unterQuote(m, r)).toEqual([]);
    expect(r.offen.filter((x) => x.quoteFehlt)).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    /* Jeden Tag mindestens eine Fachkraft im Frühdienst. */
    expect(fkTage(r)).toBeGreaterThanOrEqual(31);
  });
  it("die Besetzung bleibt bei der Kopfzahl (nur Auswahl, keine Auffüllung über den Bedarf), wenn die Quote damit erreichbar ist", () => {
    const m = betrieb();
    const r = plane(m);
    mitTagesdatum(HEUTE, () => {
      const s = { ...m, abweichungen: r.abweichungen };
      for (const d of TAGE) expect(besetzung(s, d).F.anzahl, d).toBe(2);
    });
  });
  it("jede Einteilung besteht die unveränderte Nachprüfung (Ruhezeit, ArbZG, Höchstzahl); deterministisch", () => {
    const m = betrieb();
    const r = plane(m), r2 = plane(m);
    expect(JSON.stringify(r2)).toBe(JSON.stringify(r));
    const s = { ...m, abweichungen: r.abweichungen };
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, s, r.gesetzt, neuesVorgabenBudget()));
    expect(np.durch).toBe(true);
    expect(np.gesetz).toBe(0);
  });
  it("auch mit der festen Höchstzahl (ohne sollOrientiert) werden Fachkräfte bevorzugt: Quote an den ersten Tagen erfüllt, keine Einteilung über die Höchstzahl", () => {
    const m = betrieb();
    const r = plane(m, { sollOrientiert: false });
    const je = {}; for (const g of r.gesetzt) je[g.personId] = (je[g.personId] || 0) + 1;
    for (const n of Object.values(je)) expect(n).toBeLessThanOrEqual(3);
    /* Die vier Fachkräfte haben je drei Dienste; die ersten zwölf Tage haben dadurch eine Fachkraft, später fehlt die Quote ausdrücklich. */
    const unter = unterQuote(m, r);
    const offenQ = r.offen.filter((x) => x.quoteFehlt).map((x) => x.datum);
    expect(offenQ.length).toBeGreaterThan(0);
    for (const d of unter) expect(offenQ.includes(d) || r.offen.some((x) => x.datum === d), d).toBe(true);
  });
  it("Quote einer zweiten Dienstart (Spätdienst) wirkt unabhängig; Dienstarten ohne Quote bleiben unberührt", () => {
    const m = betrieb({ bedarf: [2, 2, 0] });
    m.dienstarten[1].fachkraftQuote = 0.5;
    const r = plane(m);
    expect(unterQuote(m, r, "F")).toEqual([]);
    expect(unterQuote(m, r, "S")).toEqual([]);
  });
});

describe("3. Quote ist die einzige Lücke: nur eine Fachkraft", () => {
  it("Frühdienst mit Bestandsbesetzung ohne Fachkraft: der Planer ergänzt eine Fachkraft (über den Bedarf), nie eine andere Person", () => {
    const m = betrieb();
    /* Bestand: am 10. sind zwei Nicht-Fachkräfte im Frühdienst (Kopfzahl erreicht, Quote nicht). */
    m.abweichungen = { [`p01|${YM}-10`]: "F", [`p02|${YM}-10`]: "F" };
    const r = plane(m);
    const am10 = r.gesetzt.filter((g) => g.datum === `${YM}-10` && g.dienstId === "F");
    expect(am10.length).toBeGreaterThan(0);
    for (const g of am10) expect(FK.includes(g.personId), g.personId).toBe(true);
    expect(unterQuote(m, r)).toEqual([]);
  });
  it("eine Quote von 100 Prozent: nur Fachkräfte füllen die Stelle", () => {
    const m = betrieb({ quote: 1 });
    const r = plane(m);
    for (const g of r.gesetzt.filter((x) => x.dienstId === "F")) expect(FK.includes(g.personId), g.personId).toBe(true);
  });
});

describe("4. Das Regelwerk wird nie umgangen; die unerreichbare Quote ist ein Grund im Bericht", () => {
  it("eine einzige Fachkraft, Quote 100 Prozent: die Kopfzahl wird weiter gefüllt (nicht leer lassen), die verfehlte Quote bleibt als offene Stelle sichtbar", () => {
    const m = betrieb({ quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    const r = plane(m);
    expect(r.status).toBe("ok");
    /* Jeden Tag steht jemand im Frühdienst (Kopfzahl), die Fachkraft nur, solange ihre Höchstzahl reicht. */
    mitTagesdatum(HEUTE, () => { const s = { ...m, abweichungen: r.abweichungen }; for (const d of TAGE) expect(besetzung(s, d).F.anzahl, d).toBeGreaterThanOrEqual(1); });
    const offenQ = r.offen.filter((x) => x.quoteFehlt);
    expect(offenQ.length).toBeGreaterThan(0);
    for (const x of offenQ) { expect(x.fehlt).toBe(0); expect(["fachkraftquote", "hoechstzahl"]).toContain(x.grund); }
    /* Beide Gründe kommen vor: die Höchstzahl der einzigen Fachkraft (Soll-Modus) und die Quote selbst (Fachkraft zulässig nirgends, z. B. Ruhezeit/Dienste in Folge). */
    expect(new Set(offenQ.map((x) => x.grund))).toEqual(new Set(["fachkraftquote", "hoechstzahl"]));
    /* Nie eine Einteilung der Fachkraft über ihre Höchstzahl: mehr Dienste als Monatssoll (40 h/Woche, 8-h-Dienste) und Mehrarbeit gibt es nicht. */
    expect(r.gesetzt.filter((g) => g.personId === "p00").length).toBeLessThanOrEqual(31);
    /* Offen heißt genau: die Anzeige (fachkraftLage) sieht die Quote verfehlt; an allen anderen Tagen ist sie erreicht. */
    expect(unterQuote(m, r)).toEqual(offenQ.map((x) => x.datum).sort());
    expect(r.rang.gesetz).toBe(0);
  });
  it("Fachkraft in der Ruhezeit (Nachtdienst des Bestands am Vortag): nicht eingeteilt, die Stelle wird mit einer anderen Person besetzt, die Quote bleibt offen", () => {
    const m = betrieb({ quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    /* p00 arbeitet am 9. im Nachtdienst (Bestand) und kann am 10. nicht im Frühdienst arbeiten (Ruhezeit § 5 ArbZG). */
    m.abweichungen = { [`p00|${YM}-09`]: "N" };
    const r = plane(m);
    const a10 = r.gesetzt.find((g) => g.datum === `${YM}-10` && g.dienstId === "F");
    expect(a10).toBeDefined();
    expect(a10.personId).not.toBe("p00");
    expect(r.offen.find((x) => x.datum === `${YM}-10` && x.dienstId === "F")).toEqual({ datum: `${YM}-10`, dienstId: "F", fehlt: 0, qualFehlt: false, quoteFehlt: true, grund: "fachkraftquote" });
    /* Der Rang „Gesetz“ bleibt 0: nichts wurde gegen die Regel gesetzt; die Nachprüfung besteht. */
    expect(r.rang.gesetz).toBe(0);
    const s = { ...m, abweichungen: r.abweichungen };
    expect(mitTagesdatum(HEUTE, () => nachpruefen(m, s, r.gesetzt, neuesVorgabenBudget())).durch).toBe(true);
  });
  it("Kopfzahl erreicht, nur die Quote fehlt, die einzige Fachkraft ist in der Ruhezeit: offen mit „quoteFehlt“ und Grund „fachkraftquote“", () => {
    const m = betrieb({ quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    m.abweichungen = { [`p00|${YM}-09`]: "N", [`p05|${YM}-10`]: "F" };   // am 10. steht eine Nicht-Fachkraft im Bestand
    const r = plane(m);
    expect(r.gesetzt.find((g) => g.datum === `${YM}-10`)).toBeUndefined();
    const x = r.offen.find((o) => o.datum === `${YM}-10` && o.dienstId === "F");
    expect(x).toEqual({ datum: `${YM}-10`, dienstId: "F", fehlt: 0, qualFehlt: false, quoteFehlt: true, grund: "fachkraftquote" });
  });
});

describe("5. Bericht", () => {
  const offenQuote = () => {
    const m = betrieb({ quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    m.abweichungen = { [`p00|${YM}-09`]: "N", [`p05|${YM}-10`]: "F" };
    return { m, r: plane(m) };
  };
  it("„fachkraftquote“ ist ein Grund der offenen Stelle mit Text in der Oberfläche; die Liste der Gründe bleibt Wertliste des Kerns", () => {
    expect(BERICHT_GRUENDE).toContain("fachkraftquote");
    expect(BERICHT_STELLE_GRUND_TEXT.fachkraftquote).toMatch(/Fachkraftquote/);
    expect(Object.keys(BERICHT_STELLE_GRUND_TEXT).sort()).toEqual([...BERICHT_GRUENDE].sort());
  });
  it("der Erfüllungsbericht nennt die Quote als Konflikt (Art, Grund) und als offene Qualifikationsstelle", () => {
    const { m, r } = offenQuote();
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok).toBe(true);
    const k = b.konflikte.find((x) => x.datum === `${YM}-10`);
    expect(k).toMatchObject({ dienstId: "F", art: "fachkraftquote", fehlt: 0, qualFehlt: false, quoteFehlt: true, ursache: "grund", grund: "fachkraftquote" });
    const q = b.kategorien.find((x) => x.kategorie === "qualifikation");
    expect(q.status).toBe("offen");
    expect(q.offen).toBeGreaterThan(0);
  });
  it("ein Bericht ohne wirkende Quote enthält weder Feld noch Art „fachkraftquote“", () => {
    const m = betrieb({ mitQuote: false, bedarf: [3, 3, 3] });
    const r = plane(m);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok).toBe(true);
    expect(JSON.stringify(b).includes("quoteFehlt")).toBe(false);
    expect(JSON.stringify(b).includes("fachkraftquote")).toBe(false);
  });
  it("eine Quote, die der Vorschlag nicht als offen führt, aber der Bestand verlangt, lässt den Bericht scheitern (kein stilles Abweichen)", () => {
    const { m, r } = offenQuote();
    const falsch = { ...r, offen: r.offen.map((x) => { const { quoteFehlt: _q, ...rest } = x; return rest; }) };
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, falsch));
    expect(b.ok).toBe(false);
  });
  it("die Antwort des Servers (Schema) lässt `quoteFehlt` zu, die Anzeige nennt die Quote und den Grund", () => {
    const { m, r } = offenQuote();
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.berichtGrund).toBeNull();
    expect(a.bericht).not.toBeNull();
    const k = a.bericht.konflikte.find((x) => x.datum === `${YM}-10`);
    expect(k.quoteFehlt).toBe(true);
    const mod = berichtAnzeige(a.bericht, null, m, YM);
    expect(mod.verfuegbar).toBe(true);
    const z = mod.konflikte.find((x) => x.key.startsWith(`${YM}-10|`));
    expect(z.was).toMatch(/Fachkraftquote nicht erreicht/);
    expect(z.warum[0]).toBe(BERICHT_STELLE_GRUND_TEXT.fachkraftquote);
  });
});

describe("6. Hilfen und Übernahme", () => {
  it("fachkraftQuoteLuecke rechnet wie fachkraftLage (aufrunden, nur gültige Nachweise)", () => {
    const m = betrieb({ quote: 0.5 });
    m.abweichungen = { [`p00|${YM}-05`]: "F", [`p01|${YM}-05`]: "F", [`p02|${YM}-05`]: "F" };   // eine Fachkraft von drei: nötig 2, fehlt 1
    mitTagesdatum(HEUTE, () => {
      const l = fachkraftLage(m, `${YM}-05`, "F");
      const b = besetzung(m, `${YM}-05`).F;
      expect(fachkraftQuoteLuecke(m, b, fachkraftQuoteDienste(m).get("F"))).toBe(l.fehlt);
      expect(l.fehlt).toBe(1);
      expect(fachkraftQuoteLuecke(m, b, undefined)).toBe(0);
    });
  });
  it("die Übernahme eines Vorschlags, dessen Einteilung nur die Quote schließt, lehnt nicht mit „keine-luecke“ ab", () => {
    const m = betrieb({ quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    m.abweichungen = { [`p05|${YM}-20`]: "F" };   // Kopfzahl am 20. aus dem Bestand; die Fachkraft ergänzt die Quote
    const r = plane(m);
    const e = r.gesetzt.find((g) => g.datum === `${YM}-20` && g.dienstId === "F");
    expect(e).toBeDefined();
    expect(e.personId).toBe("p00");
    const kontext = { rolle: "leitung", demo: false, jetzt: "2027-02-15T10:00:00.000Z", freigabe: true, bestaetigt: true };
    const pruefe = (x, v) => JSON.stringify(uebernahmePruefen(x, YM, { ...v, basis: vorschlagBasis(x, YM) }, [e], kontext));
    /* Ohne die Quote (derselbe Betrieb ohne das Feld) wäre dieselbe Einteilung keine Lücke. */
    const ohne = betrieb({ mitQuote: false, quote: 1, fk: ["p00"], bedarf: [1, 0, 0] });
    ohne.abweichungen = { [`p05|${YM}-20`]: "F" };
    expect(pruefe(ohne, r)).toContain("keine-luecke");
    expect(pruefe(m, r)).not.toContain("keine-luecke");
    expect(mitTagesdatum("2027-02-15", () => uebernahmePruefen(m, YM, { ...r, basis: vorschlagBasis(m, YM) }, [e], kontext)).ok).toBe(true);
  });
});
