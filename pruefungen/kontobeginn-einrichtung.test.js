/* ==========================================================================
   KONTOBEGINN IM EINRICHTUNGSWEG (Messung am 200-Personen-Pflegebetrieb, Lücke L5)

   Ohne einstellungen.kontobeginn zählen alle früheren Monate des Jahres als „Vormonat offen“, und der Lohnexport verlangt für jeden
   eine ausdrückliche Überstimmung. Geprüft (erfundene Daten):
   1. Die Einrichtungsliste der Leitung fragt nach dem Beginn der Stundenkonten (Vorschlag: Beginn des laufenden Monats), solange der
      Betrieb keinen hat und noch nichts abgeschlossen ist; ein Betrieb mit Abschlüssen bleibt unberührt (kein Eingriff in Bestand).
   2. Die Rückfrage vor dem Lohnexport nennt ohne Kontobeginn die Ursache und den konkreten nächsten Schritt; mit Kontobeginn
      bleibt ihr Text, wie er war.
   3. Die Karte „Beginn der Stundenkonten“ erklärt, was der Tag bedeutet, und bietet den Beginn des laufenden Monats als Vorschlag an;
      sie belegt nichts vor und setzt nichts selbst (E-KONTO-1 C: CENTRIC setzt den Tag nicht von sich aus).
   4. Der Text der Serverantwort (409 VORMONAT_OFFEN) bleibt unverändert (Vergleichsorakel W218).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { einrichtungsstand, lohnexportRueckfrage, KONTOBEGINN_LOHN_HINWEIS } from "../src/lib/fachlogik.js";
import { betrieb, plan, werktage } from "./hilfen/e-konto-bestand.mjs";

/* Feste Uhr (W129): der Vorschlag „Beginn des laufenden Monats“ hängt am Kalendertag; nur die Datumsuhr, keine Zeitgeber. */
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-17T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const WER = { rolle: "leitung", person: "l1", name: "L" };
const zu = (m, monat, heute) => {
  const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${monat}`, heute);
  expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
  return r.mandant;
};
const tage = plan([...werktage("2026-12"), ...werktage("2027-01")]);
const schritt = (m) => einrichtungsstand(m).schritte.find((x) => x.id === "kontobeginn");
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("1. Einrichtungsliste", () => {
  it("ohne Kontobeginn und ohne Abschluss: offener Schritt mit Ziel „Betrieb“ und dem Vorschlag im Text", () => {
    const s = schritt(betrieb({}, tage));
    expect(s).toMatchObject({ erledigt: false, ziel: "betrieb", titel: "Beginn der Stundenkonten festlegen" });
    expect(s.text).toContain("Beginn des laufenden Monats");
    expect(einrichtungsstand(betrieb({}, tage)).offen.map((x) => x.id)).toContain("kontobeginn");
  });
  it("mit Kontobeginn erledigt", () => {
    expect(schritt(betrieb({ kontobeginn: "2026-12-01" }, tage)).erledigt).toBe(true);
    expect(einrichtungsstand(betrieb({ kontobeginn: "2026-12-01" }, tage)).offen.map((x) => x.id)).not.toContain("kontobeginn");
  });
  it("Bestandsbetrieb mit Abschluss ohne Kontobeginn: der Schritt zählt nicht als offen (nichts ändert sich an ihm)", () => {
    const m = zu(betrieb({}, tage), "2026-12", "2027-01-04");
    expect(schritt(m).erledigt).toBe(true);
  });
  it("die übrigen Schritte und ihre Reihenfolge bleiben; der Schritt steht vor der ersten Planfreigabe", () => {
    const ids = einrichtungsstand(betrieb({}, tage)).schritte.map((x) => x.id);
    expect(ids).toEqual(["personal", "rollen", "quals", "mindest", "kontobeginn", "freigabe"]);
  });
});

describe("2. Rückfrage vor dem Lohnexport", () => {
  it("ohne Kontobeginn: Ursache und nächster Schritt stehen im Text; der Grund „vor der Inbetriebnahme“ wird genannt", () => {
    const m = zu(betrieb({}, tage), "2026-12", "2027-01-04");
    const r = lohnexportRueckfrage(m, "2026-12");
    expect(r.vormonate).toBe(true);
    expect(r.ohneBeginn).toBe(true);
    expect(r.offen).toHaveLength(11);
    expect(r.text).toContain(KONTOBEGINN_LOHN_HINWEIS);
    expect(r.text).toContain("Beginn der Stundenkonten");
    expect(r.text).toContain("Vormonate vor der Inbetriebnahme");
    expect(r.text).toContain("Betrieb → Standorte und Schalter");
    expect(r.text).toMatch(/Vorschlag: Beginn des laufenden Monats/);
  });
  it("die genannte Kategorie gibt es wirklich (dieselbe Liste wie der Server)", async () => {
    const { VORMONAT_KATEGORIEN } = await import("../server/lib/monatsabschluss.mjs");
    expect(VORMONAT_KATEGORIEN.vor_inbetriebnahme).toContain("Vormonate vor der Inbetriebnahme");
  });
  it("mit Kontobeginn (1. Dezember): keine Rückfrage, kein Hinweis", () => {
    const m = zu(betrieb({ kontobeginn: "2026-12-01" }, tage), "2026-12", "2027-01-04");
    const r = lohnexportRueckfrage(m, "2026-12");
    expect(r.vormonate).toBe(false);
    expect(r.ohneBeginn).toBe(false);
    expect(r.text).not.toContain("Beginn der Stundenkonten");
  });
  it("mit Kontobeginn und einem echten offenen Vormonat: der Text nennt den Vormonat, aber keine falsche Ursache", () => {
    const m = zu(betrieb({ kontobeginn: "2026-10-15" }, tage), "2026-12", "2027-01-04");
    const r = lohnexportRueckfrage(m, "2026-12");
    expect(r.offen).toEqual(["2026-10", "2026-11"]);
    expect(r.ohneBeginn).toBe(false);
    expect(r.text).not.toContain("kein Beginn der Stundenkonten");
  });
  it("ein Monat, der mit Kontobeginn abgeschlossen wurde, behält seine Grundlage: ein später entfernter Beginn ändert den Hinweis nicht", () => {
    const m = zu(betrieb({ kontobeginn: "2026-12-01" }, tage), "2026-12", "2027-01-04");
    const ohne = { ...m, einstellungen: { ...m.einstellungen, kontobeginn: undefined } };
    expect(lohnexportRueckfrage(ohne, "2026-12").ohneBeginn).toBe(false);
  });
});

describe("3. Karte „Beginn der Stundenkonten“", () => {
  const karte = lies("src/ansichten/offline-schalter.jsx");
  it("erklärt die Bedeutung und bietet den Beginn des laufenden Monats als Vorschlag an, nur auf Knopfdruck", () => {
    expect(karte).toContain("Was der Tag bedeutet:");
    expect(karte).toContain('data-vermerk="kontobeginn-vorschlag"');
    expect(karte).toContain("Vorschlag einsetzen");
    expect(karte).toContain("Gespeichert wird erst mit „Übernehmen“.");
    expect(karte).toContain("const vorschlag = `${betriebstag().slice(0, 7)}-01`;");
    /* keine Vorbelegung, kein stilles Setzen: der Eingabewert beginnt mit dem gespeicherten (hier leer), setzeKontobeginn nur im Knopf „Übernehmen“ */
    expect(karte).toContain('const [wert, setWert] = useState(kb);');
    expect(karte.match(/akt\.setzeKontobeginn\(/g)).toHaveLength(1);
    expect(karte).toContain("Der Tag gilt nicht rückwirkend für Monate, die schon");
  });
});

describe("4. Serverantwort unverändert", () => {
  it("der Text von VORMONAT_OFFEN steht im Server wie bisher (Vergleichsorakel W218 pinnt die ganze Antwort)", () => {
    const q = lies("server/lib/monatsabschluss.mjs");
    expect(q).toContain("`Vormonat offen (${liste(vormonate.offen)}) — das Konto (Mehrarbeit) von ${monatText(monat)} ist vorläufig.`");
    expect(q).toContain('+ " Bestätigen nur ausdrücklich, mit Kategorie und Begründung." };');
  });
});
