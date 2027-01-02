/* W179 (F23, Befund T-d3): Das Löschbuch spielt einen Löschlauf nach einer Wiederherstellung mit `raeumen(m, tag)`
   nach — OHNE die Sperrmenge des ursprünglichen Laufs (loeschbuch.mjs, bestandBereinigen). Der Datenschutzlauf löscht
   Arten mit vorläufiger Regel nicht (S-8, loeschregeln.mjs gesperrteArten; datenschutzlauf.mjs raeumen mit `gesperrt`),
   das Nachspielen aber schon: Nach einem Restore wäre mehr gelöscht als im Original.

   Wirkung heute: keine. Das Nachspielen läuft nur mit CENTRIC_LOESCHBUCH=true (live aus), und ein Datenschutzlauf
   schreibt nur im Modus `an` (live `vorschau`) — ohne geschriebenen Lauf kein Löschbucheintrag mit Sperrmenge. Der
   Löschlauf der Leitung rechnet ohne Sperrmenge, das Nachspielen gibt ihn deshalb genau wieder (Kontrolltest unten).

   Der Rot-Test (it.fails) hält den Befund fest, bis das Löschbuch die Sperrmenge je Lauf trägt (F23 (d), Feld `ohne`).
   Nur synthetische Daten, feste Uhr. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const P = "pfeffer-w179-loeschbuch-sperrmenge-0123456789";
const TAG_LAUF = "2026-11-20";
let L, A, R;

beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-20T03:00:00Z"));
  process.env.CENTRIC_PFEFFER = P;
  L = await import("../server/lib/loeschbuch.mjs");
  A = await import("../server/lib/aufbewahrung.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
});
afterAll(() => { vi.useRealTimers(); });

/* Ein Betrieb mit einem abgelaufenen Rückgängig-Datensatz des Planers (Regel AUFB-PLANER-RUECK-01, heute vorläufig). */
const betrieb = () => ({
  id: "haus-sperre",
  personen: [{ id: "pers-w179", vorname: "Probina", nachname: "Musterfrau" }],
  aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
  planerRueckgaengig: [{ id: `pu-${"a".repeat(32)}`, ym: "2026-08", vorher: {} }],
});
const bestandAlt = () => ({ version: 9, mandanten: [betrieb()] });

/** Nachspielen wie nach einem Restore: Einträge aus dem Schreiben des Laufs, dann bestandBereinigen auf dem alten Stand. */
function nachspielen(neuM) {
  const buch = L.loeschbuchNeu();
  for (const e of L.loeschungenAusSchreiben(bestandAlt(), { mandanten: [neuM] }))
    L.eintragAnhaengen(buch, { ...e, raum: "raum-w179" }, TAG_LAUF, P);
  expect(buch.eintraege.map((e) => e.art)).toEqual(["loeschlauf"]);
  return L.bestandBereinigen(buch, bestandAlt(), "raum-w179", { raeumen: A.raeumen, anonymisiere: A.anonymisiere, pfeffer: P })
    .bestand.mandanten[0];
}

describe("W179 T-d3: Nachspielen eines Löschlaufs nach Wiederherstellung", () => {
  it("Vorbedingung: die Regel der Planer-Rückgängig-Daten ist vorläufig, der Datensatz fällig", () => {
    expect(R.gesperrteArten(R.LOESCHREGELN, TAG_LAUF).has("planerRueckgaengig")).toBe(true);
    expect(A.raeumen(betrieb(), TAG_LAUF).mandant.planerRueckgaengig).toBeUndefined();
  });

  it("Kontrolle: Nachspielen ohne `ohne` wendet vorläufige Regelsperren aus LOESCHREGELN an (S-8/S-9)", () => {
    const mitRegeln = A.raeumen(betrieb(), TAG_LAUF, { gesperrt: R.gesperrteArten(R.LOESCHREGELN, TAG_LAUF) }).mandant;
    expect(mitRegeln.planerRueckgaengig).toHaveLength(1);
    expect(nachspielen(mitRegeln)).toEqual(mitRegeln);
  });

  it("Datenschutzlauf mit Sperrmenge (S-8): das Nachspielen löscht nicht mehr als das Original", () => {
    const original = A.raeumen(betrieb(), TAG_LAUF, { gesperrt: R.gesperrteArten(R.LOESCHREGELN, TAG_LAUF) }).mandant;
    expect(original.planerRueckgaengig).toHaveLength(1);                 // der Lauf selbst hält den Datensatz zurück
    const wieder = nachspielen(original);
    expect(wieder.planerRueckgaengig).toEqual(original.planerRueckgaengig);
    expect(wieder).toEqual(original);
  });
});
