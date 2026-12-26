/* ==========================================================================
   W194 = F37 (Betreiberentscheidung 2026-12-05 11:00): Löschlauf der Leitung vs. Nachspielen nach einer Rücksicherung bei
   eingefrorenem Ist (`istEingefroren`). Konzept: docs/acc45/F37-EINGEFRORENES-IST-NACHSPIELEN.md.

   Die rechtliche Prüfung steht aus; diese Datei nimmt sie nicht vorweg. Sie hält den Befund rein (ohne Server, ohne
   Ablage) präzise fest und beschreibt die Zielvarianten als `it.fails` bzw. `it.todo`. Nichts wird produktiv gelöscht,
   kein Schalter wird gesetzt. Die Probe über HTTP steht schon als `it.fails` in w179-loeschbuch-ohne.test.js.

   Modell der Kette (rein): Die Schreibkette übernimmt `istEingefroren` nie aus dem Inhalt (daten.mjs, WP-16 N4; rechte.mjs),
   sie behält den Serverstand. Ein Löschlauf über die Kette ist also „raeumen, aber mit dem alten eingefrorenen Ist“.
   Synthetische Daten; feste Uhr (nur Date gefälscht).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const P = "pfeffer-nur-zum-pruefen-w194-f37-0123456789";
const RAUM = "w194-f37";
let A, LB, HEUTE, tag;

const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

/** Betrieb mit altem Plan (fällig) und eingefrorenem Ist eines abgeschlossenen Monats jenseits der Plandatenfrist.
    `exportiert`: der Monat ist als Lohnexport bestätigt (Lohnunterlage, eigene Frist). */
function betrieb({ exportiert = false } = {}) {
  const alt = tag(-1000), mon = alt.slice(0, 7), jung = tag(-20);
  return { id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    einstellungen: { ruhezeit: 11 }, personen: [person("a1", "mitarbeiter"), person("l1", "leitung")],
    abweichungen: { [`a1|${alt}`]: "F", [`a1|${tag(-900)}`]: "F", [`a1|${jung}`]: "F" }, erfassung: {}, einstempeln: {},
    monatsabschluss: { [mon]: { abgeschlossen: true, am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", ...(exportiert ? { lohnexportiert: true } : {}),
      verlauf: [{ id: "v1", art: "abschluss", am: `${tag(-990)}T08:00:00.000Z`, wer: "l1", grund: "" }] } },
    istEingefroren: { [`a1|${alt}`]: { d: "F", std: 7.5, e: 1, nm: ["a1", "Na1", "V"] }, [`a1|${jung}`]: { d: "F", std: 7.5, e: 1, nm: ["a1", "Na1", "V"] } },
    planerRueckgaengig: [], aufbewahrung: {}, aenderungen: [], protokoll: [] };
}
const KALT = () => `a1|${tag(-1000)}`;
const KJUNG = () => `a1|${tag(-20)}`;

/** Original eines Löschlaufs über die Kette (Leitung): raeumen, das eingefrorene Ist bleibt der Serverstand. */
const ueberKette = (m) => ({ ...A.raeumen(m, HEUTE).mandant, istEingefroren: m.istEingefroren });
/** Original des Datenschutzlaufs (Modus „an“): raeumen direkt. */
const direkt = (m) => A.raeumen(m, HEUTE).mandant;

/** Buchen wie bestand.mjs (Clientweg bzw. Serverweg) und auf den alten Stand nachspielen wie nach einem Restore. */
function nachspielen(altM, neuM, o = {}) {
  const buch = LB.loeschbuchNeu();
  for (const e of LB.loeschungenAusSchreiben({ mandanten: [altM] }, { mandanten: [neuM] }, o)) LB.eintragAnhaengen(buch, { ...e, raum: RAUM }, HEUTE, P);
  LB.loeschbuchPruefen({ ...buch, siegel: LB.loeschbuchSiegel(buch, P) }, P);
  const wieder = LB.bestandBereinigen(buch, { mandanten: [altM] }, RAUM, { raeumen: A.raeumen, anonymisiere: A.anonymisiere, pfeffer: P }).bestand.mandanten[0];
  return { buch, wieder };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  process.env.CENTRIC_PFEFFER = P;
  A = await import("../server/lib/aufbewahrung.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterAll(() => { vi.useRealTimers(); });

describe("F37 Befund (Ist-Stand, rein)", () => {
  it("raeumen entfernt eingefrorenes Ist jenseits der Plandatenfrist (nicht exportierter Monat), jüngeres bleibt", () => {
    const m = direkt(betrieb());
    expect(m.istEingefroren).not.toHaveProperty(KALT());
    expect(m.istEingefroren).toHaveProperty(KJUNG());
    expect(m.abweichungen).not.toHaveProperty(KALT());                         // der Plan desselben Tages geht ebenso
  });

  it("die Kette behält es: Original (Kette) und Nachspielen weichen genau um diesen einen Schlüssel ab", () => {
    const alt = betrieb();
    const original = ueberKette(alt);
    expect(original.istEingefroren).toHaveProperty(KALT());
    const { wieder } = nachspielen(alt, original);
    expect(wieder.istEingefroren).not.toHaveProperty(KALT());
    /* Alles andere gleich: der Befund betrifft nur das eingefrorene Ist. */
    expect({ ...wieder, istEingefroren: null }).toEqual({ ...original, istEingefroren: null });
    expect(Object.keys(original.istEingefroren).filter((k) => !(k in wieder.istEingefroren))).toEqual([KALT()]);
  });

  it("der Löschbucheintrag unterscheidet die Wege nicht: Kette und Datenschutzlauf buchen denselben Eintrag", () => {
    const alt = betrieb();
    const ausKette = LB.loeschungenAusSchreiben({ mandanten: [alt] }, { mandanten: [ueberKette(alt)] });
    const ausDirekt = LB.loeschungenAusSchreiben({ mandanten: [alt] }, { mandanten: [direkt(alt)] });
    expect(ausKette).toEqual([{ art: "loeschlauf", mandantId: "m1", tag: HEUTE }]);
    expect(ausDirekt).toEqual(ausKette);
    /* Auch auf dem Serverweg (Schalter CENTRIC_LOESCHWEG_KONTROLLIERT) trägt `ohne` keinen Code für das eingefrorene Ist. */
    expect([...LB.OHNE_CODES]).not.toContain("istEingefroren");
    expect([...A.SPERR_CODES]).toEqual([...LB.OHNE_CODES]);
  });

  it("Datenschutzlauf (raeumen direkt): Nachspielen = Original — die Lücke besteht nur für Läufe über die Kette", () => {
    const alt = betrieb();
    const original = direkt(alt);
    expect(nachspielen(alt, original).wieder).toEqual(original);
  });

  it("exportierter Monat (Lohnunterlage): beide Wege behalten das eingefrorene Ist — kein Befund", () => {
    const alt = betrieb({ exportiert: true });
    expect(direkt(alt).istEingefroren).toHaveProperty(KALT());
    const original = ueberKette(alt);
    expect(nachspielen(alt, original).wieder.istEingefroren).toEqual(original.istEingefroren);
  });

  it("vorläufige Fristen (S-8): mit der Sperre „plan“ bleibt das eingefrorene Ist auch beim Nachspielen (Serverweg)", () => {
    const alt = betrieb();
    const gesperrt = new Set(["plan"]);
    const original = { ...A.raeumen(alt, HEUTE, { gesperrt, sperrVermerk: true }).mandant, istEingefroren: alt.istEingefroren };
    const { buch, wieder } = nachspielen(alt, original, { ohne: true });
    expect(buch.eintraege[0].ohne).toEqual(["plan"]);
    expect(wieder.istEingefroren).toEqual(original.istEingefroren);
  });
});

describe("F37 Ziel (gemeinsam für jede Variante)", () => {
  /* Invariante aus F23 (d): Das Nachspielen löscht nie mehr als das Original. Rot, bis eine Variante entschieden ist. */
  it.fails("Lauf über die Kette: Nachspielen = Original (Invariante „nie mehr als das Original“)", () => {
    const alt = betrieb();
    const original = ueberKette(alt);
    expect(nachspielen(alt, original).wieder).toEqual(original);
  });
});

describe("F37 Zielvarianten (Konzept §4; Entscheidung nach der rechtlichen Prüfung)", () => {
  /* Variante A — Marke im Eintrag: Läufe über die Kette buchen einen Sperrcode für das eingefrorene Ist; das Nachspielen
     behält es dann. Format des Löschbuchs erweitert (MAC), nur hinter einem dunklen Schalter. */
  it.fails("A: Sperrcode „istEingefroren“ ist bekannt (OHNE_CODES = SPERR_CODES)", () => {
    expect([...LB.OHNE_CODES]).toContain("istEingefroren");
    expect([...A.SPERR_CODES]).toContain("istEingefroren");
  });
  it.fails("A: raeumen mit der Sperre „istEingefroren“ behält eingefrorenes Ist jenseits der Frist, löscht den Plan weiter", () => {
    const m = A.raeumen(betrieb(), HEUTE, { gesperrt: new Set(["istEingefroren"]) }).mandant;
    expect(m.abweichungen).not.toHaveProperty(KALT());
    expect(m.istEingefroren).toHaveProperty(KALT());
  });
  it.todo("A: Teilausführung der Leitung und Speichern (Kette) buchen `ohne` mit „istEingefroren“, der Datenschutzlauf nicht");
  it.todo("A: ein älteres Bild weist einen Eintrag mit dem neuen Code ab (fail-closed 503) — Rückweg dokumentiert");

  /* Variante B — Original angleichen: Der Löschlauf der Leitung entfernt eingefrorenes Ist jenseits der Frist wie raeumen
     (exportierte Monate bleiben über lohn.bleibt). Setzt die rechtliche Einordnung des eingefrorenen Ist voraus. */
  it.todo("B: Löschlauf der Leitung entfernt eingefrorenes Ist nicht exportierter Monate jenseits der Frist (Serveraktion, Protokoll)");
  it.todo("B: Vorschau und Bericht der Leitung nennen die Zahl der eingefrorenen Ist-Tage");

  /* Variante C — eigene Eintragsart: Nur ein Eintrag „datenschutzlauf“ entfernt beim Nachspielen eingefrorenes Ist; Einträge
     „loeschlauf“ behalten es. Altbestand (Einträge vor der Änderung) bleibt mehrdeutig. */
  it.todo("C: Datenschutzlauf bucht eine eigene Eintragsart; Nachspielen eines „loeschlauf“ behält eingefrorenes Ist");
  it.todo("C: Altbestand — ein Eintrag alter Form wird wie heute nachgespielt (nichts Gelöschtes kehrt zurück)");

  /* Variante D — Status quo, dokumentiert: Nachspielen löscht überfälliges eingefrorenes Ist; die Abweichung wird als
     bewusste Ausnahme der Invariante festgehalten (Restore-Protokoll nennt die Zahl). */
  it.todo("D: Nachspielen meldet die Zahl eingefrorener Ist-Tage, die über das Original hinaus entfernt wurden");
});
