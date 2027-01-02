/* ==========================================================================
   W67 R9 (WP15-F15-2, Prüfauftrag der Betreiberentscheidung 29.11. Nr. 4):
   „Umgehen gekennzeichnete Stempelkorrekturen unbemerkt die Freigabesicherheit?“

   Befund: Leitung UND Planung (staff.edit) können die eigene Zeit über
   POST /api/stempel-korrektur ohne zweite Person ändern; das Ereignis trägt
   selbstfreigabe: true, die Spur nennt es — die Spur liest aber nur der
   Betreiber. Im Betrieb sah es niemand. Die Selbstauskunft verlangt dagegen
   Vier-Augen (403).

   Entscheidung F15-2 Option A: Die gekennzeichneten Korrekturen bleiben
   (keine Sperre). Kleinste Behebung: Der Monatsabschluss zählt sie, vermerkt
   die Zahl im Verlauf und nennt sie der abschließenden Person als Hinweis.
   Nur Zahlen, keine Personen. Sicherheitsbezug: Opus-Prüfung.
   ========================================================================== */
// zeit-ok: nur feste Zeitpunkte als Argumente, keine Uhr gelesen
import { describe, it, expect } from "vitest";
import { abschliessen, selbstfreigabenImMonat, SELBSTFREIGABE_HINWEIS } from "../server/lib/monatsabschluss.mjs";
import { korrekturAnhaengen } from "../server/lib/stempelintegritaet.mjs";

const JETZT = new Date("2026-11-05T09:00:00.000Z");
const WER_L = { personId: "l1", name: "V L1", rolle: "leitung" };
const st = (s, e, korrekturen) => ({ start: s, startAm: "x", ende: e, endeAm: "y", ...(korrekturen ? { korrekturen } : {}) });
const kor = (id, selbst, wann = "2026-10-29T10:00:00.000Z") => ({ id, wann, grund: "Zeit laut Dienstbuch korrigiert",
  vorher: null, nachher: { start: "06:00", ende: "14:00" }, wer: { personId: "p1", name: null, rolle: "planer" }, ...(selbst ? { selbstfreigabe: true } : {}) });
const basis = (einstempeln) => ({ id: "m1", personen: [{ id: "a1" }, { id: "p1" }, { id: "l1" }], dienstarten: [], abweichungen: {},
  einstempeln,
  erfassung: Object.fromEntries(Object.keys(einstempeln).map((k) => [k, { start: "06:00", ende: "14:00", bestaetigt: true }])) });

describe("W67 R9: Selbstfreigaben bleiben im Betrieb nicht unbemerkt", () => {
  /* W78 F4 (ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4): Option A ist abgelöst — gesperrt statt gezählt. Vorher: Ereignis mit
     selbstfreigabe: true. Ältere Ereignisse mit dem Kennzeichen zählt der Monatsabschluss weiter (unten, unverändert). */
  it("Planung (staff.edit, ohne org.edit) korrigiert die eigene Zeit ⇒ 403 SELBSTKORREKTUR (W78 F4; vorher gekennzeichnet)", () => {
    const m = basis({ "p1|2026-10-28": st("06:00", "13:00") });
    const r = korrekturAnhaengen(m, { personId: "p1", datum: "2026-10-28", start: "06:00", ende: "14:00", pause: 30, grund: "Eigene Zeit laut Dienstbuch" },
      { personId: "p1", name: "P", rolle: "planer" }, JETZT, "k-1");
    expect([r.status, r.code]).toEqual([403, "SELBSTKORREKTUR"]);
  });

  it("selbstfreigabenImMonat zählt nur Korrekturen in eigener Sache im Monat", () => {
    const m = basis({
      "p1|2026-10-28": st("06:00", "14:00", [kor("k-1", true), kor("k-2", false)]),
      "l1|2026-10-29": st("06:00", "14:00", [kor("k-3", true)]),
      "p1|2026-09-30": st("06:00", "14:00", [kor("k-4", true)]),
      "a1|2026-10-27": st("06:00", "14:00", [kor("k-5", false)]),
    });
    expect(selbstfreigabenImMonat(m, "2026-10")).toBe(2);
    expect(selbstfreigabenImMonat(m, "2026-09")).toBe(1);
    expect(selbstfreigabenImMonat(m, "2026-08")).toBe(0);
    expect(selbstfreigabenImMonat({}, "2026-10")).toBe(0);
    expect(selbstfreigabenImMonat({ einstempeln: { "p1|2026-10-28": { korrekturen: "kaputt" } } }, "2026-10")).toBe(0);
  });

  it("Abschluss mit Selbstfreigaben: Zahl im Verlauf, Hinweis an die abschließende Person, keine Sperre, keine Person", () => {
    const m = basis({ "p1|2026-10-28": st("06:00", "14:00", [kor("k-1", true)]), "l1|2026-10-29": st("06:00", "14:00", [kor("k-3", true)]) });
    const r = abschliessen(m, { monat: "2026-10" }, WER_L, JETZT, "ma-1", "2026-11-05");
    expect("status" in r, JSON.stringify(r)).toBe(false);
    if ("status" in r) return;
    expect(r.ereignis.selbstfreigaben).toBe(2);
    expect(r.mandant.monatsabschluss["2026-10"].verlauf.at(-1).selbstfreigaben).toBe(2);
    expect(r.hinweise).toEqual([SELBSTFREIGABE_HINWEIS(2)]);
    expect(SELBSTFREIGABE_HINWEIS(2)).toMatch(/2 Stempelkorrekturen/);
    expect(SELBSTFREIGABE_HINWEIS(1)).toMatch(/1 Stempelkorrektur /);
    expect(SELBSTFREIGABE_HINWEIS(2)).toMatch(/selbst betroffen/);
    /* nur die Zahl, keine Personenkennung, kein Tag. Text nach dem Opus-Review (Nachbesserung 2: auch Zugänge ohne Person)
       neu gefasst; der exakte Vergleich bleibt (pruefungen/w67-selbstfreigabe-nachbesserung.test.js). */
    expect(SELBSTFREIGABE_HINWEIS(2)).toBe("2 Stempelkorrekturen im Monat ohne zweite Person: Die korrigierende Person war jeweils selbst "
      + "betroffen oder ist keiner Person zugeordnet (Selbstfreigabe). Bitte im Korrekturverlauf der Stempel gegenlesen.");
  });

  it("Abschluss ohne Selbstfreigaben: kein Feld, kein Hinweis (Bestand unverändert)", () => {
    const m = basis({ "p1|2026-10-28": st("06:00", "14:00", [kor("k-2", false)]) });
    const r = abschliessen(m, { monat: "2026-10" }, WER_L, JETZT, "ma-1", "2026-11-05");
    if ("status" in r) throw new Error(r.grund);
    expect(r.ereignis).not.toHaveProperty("selbstfreigaben");
    expect(r).not.toHaveProperty("hinweise");
  });
});
