/* ==========================================================================
   P34-W04 — RO-3 tagesgenaue Rotation-Sicht der Schichtverantwortung

   Prüft über die echte Leseschicht (bestandFuerRolle, betriebSichtSchicht) und
   den Rückfüllungs-/Speicherweg (zusammenfuehren, schichtRueckfuellen):
     - mitarbeiter: unverändert nur eigene Einträge (rotationEigene)
     - betriebsrat: unverändert WEG
     - schichtverantwortung (SV): eigene Einträge unverändert; fremde Personen
       nur als wirksame (bestätigte) einsatz/zugehoerigkeit-Einträge in der
       eigenen, nutzbaren Einheit am heutigen Tag, ohne vermerk/pflicht/
       unbekannte Felder; fail-closed ohne Einheit, Person oder gültigen Tag
     - leitung / planer: unverändert Vollsicht
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { bestandFuerRolle, zusammenfuehren, schichtRueckfuellen } from "../server/lib/rechte.mjs";
import { betriebSichtSchicht, schichtKontext } from "../server/lib/sicht.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";

const HEUTE = heuteBerlin();
const tag = (n) => tagePlus(HEUTE, n);

const EINHEITEN = [
  { id: "e1", name: "Innere" },
  { id: "e2", name: "Chirurgie" },
  { id: "pool", name: "Springerpool", pool: true },
];
const person = (id, rolle, einheit, extra = {}) => ({
  id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra,
});
const K = (l) => Object.fromEntries(l.map((e) => [`${e.id}|${e.von}`, e]));

const ROTATIONEN = K([
  // Eigener Eintrag der SV (s1): unbestätigter Wechsel + Zukunft + Vermerk bleiben sichtbar
  { id: "sv-own-draft", personId: "s1", art: "zugehoerigkeit", einheitId: "e2", von: tag(5), bis: null, vermerk: "Eigener Hinweis" },
  { id: "sv-own-ziel", personId: "s1", art: "ziel", einheitId: "e2", von: tag(-10), pflicht: true },
  // Eigener Eintrag MA (a1)
  { id: "ma-own-ziel", personId: "a1", art: "ziel", einheitId: "e2", von: tag(-5), pflicht: true },
  // Aktiver Einsatz von b1 (Stamm e2) in e1 — für SV e1 sichtbar (ohne unbekannte/verbotene Felder)
  { id: "ein-aktiv-e1", personId: "b1", art: "einsatz", einheitId: "e1", von: tag(-2), bis: tag(3), bestaetigt: "GEHEIM-FALSCH", vermerk: "Freitext Einsatz", extra: "X" },
  // Randtage: beginnt genau heute / endet genau heute
  { id: "ein-start-heute", personId: "a1", art: "einsatz", einheitId: "e1", von: HEUTE, bis: tag(2) },
  { id: "ein-ende-heute", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(-4), bis: HEUTE },
  // Bestätigter Zugehörigkeitswechsel in e1: offen (bis: null) und befristet (bis >= heute)
  { id: "zug-best-offen", personId: "b1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bis: null, bestaetigt: tag(-2), vermerk: "Vertraulich BV-Grund", extra: 42 },
  { id: "zug-best-ohne-bis", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bestaetigt: tag(-2), vermerk: "Stiller Wechselgrund" },
  { id: "zug-best-befr", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(0), bis: tag(5), bestaetigt: tag(-1), vermerk: "Befristet geheim" },
  // Darf für SV e1 NICHT sichtbar sein:
  { id: "zug-entwurf", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bis: null, vermerk: "Entwurf ohne Bestätigung" },
  { id: "zug-bad-best", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bis: null, bestaetigt: "2026-02-31", vermerk: "Ungültiges Datum" },
  { id: "ziel-fremd", personId: "a1", art: "ziel", einheitId: "e1", von: tag(-1), pflicht: true, bestaetigt: tag(-1) },
  { id: "ein-vergangen", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(-10), bis: tag(-1) },
  { id: "zug-vergangen", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-20), bis: tag(-1), bestaetigt: tag(-25), vermerk: "Alt" },
  { id: "ein-zukunft", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(1), bis: tag(10) },
  { id: "zug-zukunft", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(1), bis: null, bestaetigt: tag(-1), vermerk: "Zukunft" },
  { id: "ein-fremde-einheit", personId: "a1", art: "einsatz", einheitId: "e2", von: tag(-2), bis: tag(2) },
  { id: "ein-pool", personId: "a1", art: "einsatz", einheitId: "pool", von: tag(-2), bis: tag(2) },
  { id: "ein-ohne-bis", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(-2) },
  { id: "ein-ungueltig-von", personId: "a1", art: "einsatz", einheitId: "e1", von: "2026-02-31", bis: tag(2) },
  { id: "ein-umgekehrt", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(2), bis: tag(-2) },
  { id: "ein-unbek-person", personId: "ghost", art: "einsatz", einheitId: "e1", von: tag(-1), bis: tag(1) },
]);

const bestand = (extra = {}) => ({
  version: 3, stand: 1, session: null,
  mandanten: [{
    id: "m1", name: "Klinik", pakete: ["klinik"], einheiten: EINHEITEN,
    einstellungen: { branchenmodule: { rotation: { an: true } } },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      person("s1", "subplaner", "e1"),
      person("s2", "subplaner", "e2"),
      person("s-pool", "subplaner", "pool"),
      person("s-leer", "subplaner", null, { zugehoerigkeit: [] }),
      person("a1", "mitarbeiter", "e1"),
      person("b1", "mitarbeiter", "e2"),
      person("br1", "betriebsrat", "ALLE"),
      person("p1", "planer", "ALLE"),
      person("l1", "leitung", "ALLE"),
    ],
    rotationen: ROTATIONEN,
    abweichungen: {}, erfassung: {}, einstempeln: {}, nachrichten: [], protokoll: [],
    ...extra,
  }],
});

describe("P34-W04 RO-3 tagesgenaue Rotation-Sicht", () => {
  it("SV e1 sieht eigene Einträge + aktive/bestätigte Einträge der eigenen Einheit heute ohne vermerk/pflicht/Fremdfelder", () => {
    const rot = bestandFuerRolle(bestand(), { rolle: "subplaner", person: "s1", betrieb: 0 }).mandanten[0].rotationen;
    const keys = Object.keys(rot).sort();
    expect(keys).toEqual([
      `ein-aktiv-e1|${tag(-2)}`,
      `ein-ende-heute|${tag(-4)}`,
      `ein-start-heute|${HEUTE}`,
      `sv-own-draft|${tag(5)}`,
      `sv-own-ziel|${tag(-10)}`,
      `zug-best-befr|${tag(0)}`,
      `zug-best-offen|${tag(-1)}`,
      `zug-best-ohne-bis|${tag(-1)}`,
    ].sort());

    // Einsatz: keine bestaetigt/vermerk/pflicht/extra Felder (auch nicht bei korruptem Eintrag)
    expect(rot[`ein-aktiv-e1|${tag(-2)}`]).toEqual({
      id: "ein-aktiv-e1", personId: "b1", art: "einsatz", einheitId: "e1", von: tag(-2), bis: tag(3),
    });
    // Bestätigter Wechsel: bestaetigt (Datum) bleibt, vermerk und extra entfallen
    expect(rot[`zug-best-offen|${tag(-1)}`]).toEqual({
      id: "zug-best-offen", personId: "b1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bis: null, bestaetigt: tag(-2),
    });
    expect(rot[`zug-best-ohne-bis|${tag(-1)}`]).toEqual({
      id: "zug-best-ohne-bis", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bestaetigt: tag(-2),
    });
    // Eigene Einträge bleiben unverändert
    expect(rot[`sv-own-draft|${tag(5)}`].vermerk).toBe("Eigener Hinweis");
    expect(rot[`sv-own-ziel|${tag(-10)}`].pflicht).toBe(true);
    // Keine Vermerke oder Geheimnisse fremder Personen im gesamten Payload
    const json = JSON.stringify(rot);
    for (const s of ["GEHEIM-FALSCH", "Freitext Einsatz", "Vertraulich BV-Grund", "Stiller Wechselgrund", "Befristet geheim", "Entwurf ohne Bestätigung"]) {
      expect(json, s).not.toContain(s);
    }
  });

  it("SV e2 sieht keine Einsätze oder Wechsel für e1, nur den eigenen Bereich e2", () => {
    const rot = bestandFuerRolle(bestand(), { rolle: "subplaner", person: "s2", betrieb: 0 }).mandanten[0].rotationen;
    expect(Object.keys(rot)).toEqual([`ein-fremde-einheit|${tag(-2)}`]);
    expect(rot[`ein-fremde-einheit|${tag(-2)}`]).toEqual({
      id: "ein-fremde-einheit", personId: "a1", art: "einsatz", einheitId: "e2", von: tag(-2), bis: tag(2),
    });
  });

  it("mitarbeiter, betriebsrat, planer und leitung bleiben unverändert", () => {
    const g = bestand();
    const maRot = bestandFuerRolle(g, { rolle: "mitarbeiter", person: "a1", betrieb: 0 }).mandanten[0].rotationen;
    expect(Object.values(maRot).every((e) => e.personId === "a1")).toBe(true);
    expect(Object.keys(maRot)).toContain(`ma-own-ziel|${tag(-5)}`);
    expect(Object.keys(maRot)).not.toContain(`ein-aktiv-e1|${tag(-2)}`);

    const br = bestandFuerRolle(g, { rolle: "betriebsrat", person: "br1", betrieb: 0 }).mandanten[0];
    expect(br.rotationen).toBeUndefined();

    expect(bestandFuerRolle(g, { rolle: "planer", person: "p1", betrieb: 0 }).mandanten[0].rotationen).toEqual(ROTATIONEN);
    expect(bestandFuerRolle(g, { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0].rotationen).toEqual(ROTATIONEN);
  });

  it("fail-closed ohne Einheit, bei Pool-Einheit, bei ALLE, ohne Person oder bei ungültigem Tag/Typ", () => {
    const g = bestand();
    const m = g.mandanten[0];
    // Pool-SV und unzugeordnete SV: keine fremden Einträge
    expect(bestandFuerRolle(g, { rolle: "subplaner", person: "s-pool", betrieb: 0 }).mandanten[0].rotationen).toEqual({});
    expect(bestandFuerRolle(g, { rolle: "subplaner", person: "s-leer", betrieb: 0 }).mandanten[0].rotationen).toEqual({});

    // ALLE darf nicht als eigene Einheit gelten
    const ctxAlle = schichtKontext(m, { rolle: "subplaner", person: "s1" }, "ALLE", HEUTE);
    expect(Object.keys(betriebSichtSchicht(m, ctxAlle).rotationen).sort()).toEqual([`sv-own-draft|${tag(5)}`, `sv-own-ziel|${tag(-10)}`].sort());

    // Ungültiges oder fehlendes heute → nur eigene Einträge (direkt am ctx, da schichtKontext tagPlus(heute) aufruft)
    const basisCtx = schichtKontext(m, { rolle: "subplaner", person: "s1" }, "e1", HEUTE);
    for (const bad of ["", "2026-02-31", "1999-01-01", null, undefined]) {
      const ctx = { ...basisCtx, heute: bad };
      expect(Object.keys(betriebSichtSchicht(m, ctx).rotationen).sort(), String(bad)).toEqual([`sv-own-draft|${tag(5)}`, `sv-own-ziel|${tag(-10)}`].sort());
    }

    // Fehlende Person → leer
    const ctxNoPerson = schichtKontext(m, { rolle: "subplaner", person: null }, "e1", HEUTE);
    expect(betriebSichtSchicht(m, ctxNoPerson).rotationen).toEqual({});

    // Array statt Objekt → leer
    const ctxOk = schichtKontext(m, { rolle: "subplaner", person: "s1" }, "e1", HEUTE);
    expect(betriebSichtSchicht({ ...m, rotationen: [Object.values(ROTATIONEN)[0]] }, ctxOk).rotationen).toEqual({});
  });

  it("Rückfüllung beim Speichern der SV erhält vermerk und verborgene Rotationen byte-gleich", () => {
    const g = bestand();
    const sv = { rolle: "subplaner", person: "s1", betrieb: 0 };
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, sv)));
    const rueck = schichtRueckfuellen(g.mandanten[0], gelesen.mandanten[0], sv);
    expect(rueck.rotationen).toEqual(ROTATIONEN);

    const gespeichert = zusammenfuehren(g, gelesen, sv);
    expect(gespeichert.verweigert).toBeUndefined();
    expect(gespeichert.mandanten[0].rotationen).toEqual(ROTATIONEN);
  });

  it("RO-3 Schreibpfad weist Ändern, Löschen, Einschleusen fremder Einträge ab und übersteht Tageswechsel", () => {
    const g = bestand();
    const sv = { rolle: "subplaner", person: "s1", betrieb: 0 };
    const lesen = () => JSON.parse(JSON.stringify(bestandFuerRolle(g, sv)));

    /* 1. Fremden sichtbaren Eintrag ändern (bis / einheitId) -> verweigert */
    for (const [label, patch] of [
      ["bis ändern", { bis: tag(9) }],
      ["einheitId ändern", { einheitId: "e2" }],
    ]) {
      const p = lesen();
      p.mandanten[0].rotationen[`ein-aktiv-e1|${tag(-2)}`] = {
        ...p.mandanten[0].rotationen[`ein-aktiv-e1|${tag(-2)}`],
        ...patch,
      };
      const erg = zusammenfuehren(g, p, sv);
      expect(erg.verweigert, label).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");
    }

    /* 2. Fremden sichtbaren Eintrag löschen -> verweigert */
    const geloescht = lesen();
    delete geloescht.mandanten[0].rotationen[`ein-aktiv-e1|${tag(-2)}`];
    expect(zusammenfuehren(g, geloescht, sv).verweigert).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");

    /* 3. Neuen fremden Einsatz / Wechsel einschleusen -> verweigert */
    for (const art of ["einsatz", "zugehoerigkeit"]) {
      const inj = lesen();
      inj.mandanten[0].rotationen[`neu-${art}|${HEUTE}`] = {
        id: `neu-${art}`, personId: "b1", art, einheitId: "e1", von: HEUTE, bis: tag(2),
        ...(art === "zugehoerigkeit" ? { bestaetigt: HEUTE } : {}),
      };
      expect(zusammenfuehren(g, inj, sv).verweigert, art).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");
    }

    /* 4. Tageswechsel nach Mitternacht: veraltete gekürzte Kopie eines gestern abgelaufenen Einsatzes
          blockiert keine unabhängige Änderung und erhält `vermerk` byte-gleich. */
    const nacht = lesen();
    const gesternKey = `ein-vergangen|${tag(-10)}`;
    nacht.mandanten[0].rotationen[gesternKey] = {
      id: "ein-vergangen", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(-10), bis: tag(-1),
    };
    const mitVermerkAlt = bestand({
      rotationen: {
        ...ROTATIONEN,
        [gesternKey]: { ...ROTATIONEN[gesternKey], vermerk: "Alt-Vermerk geheim" },
      },
    });
    const nachtErg = zusammenfuehren(mitVermerkAlt, nacht, sv);
    expect(nachtErg.verweigert).toBeUndefined();
    expect(nachtErg.mandanten[0].rotationen[gesternKey]).toEqual(mitVermerkAlt.mandanten[0].rotationen[gesternKey]);

    /* Manipulation am abgelaufenen Eintrag oder Erraten eines künftigen/unbestätigten Eintrags -> verweigert */
    const manip = JSON.parse(JSON.stringify(nacht));
    manip.mandanten[0].rotationen[gesternKey].bis = tag(5);
    expect(zusammenfuehren(mitVermerkAlt, manip, sv).verweigert).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");

    const zukunft = lesen();
    zukunft.mandanten[0].rotationen[`ein-zukunft|${tag(1)}`] = {
      id: "ein-zukunft", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(1), bis: tag(99),
    };
    expect(zusammenfuehren(g, zukunft, sv).verweigert).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");

    const zukunftExakt = lesen();
    zukunftExakt.mandanten[0].rotationen[`ein-zukunft|${tag(1)}`] = {
      id: "ein-zukunft", personId: "a1", art: "einsatz", einheitId: "e1", von: tag(1), bis: tag(10),
    };
    const zukunftErg = zusammenfuehren(g, zukunftExakt, sv);
    expect(zukunftErg.verweigert).toBeUndefined();
    expect(zukunftErg.mandanten[0].rotationen).toEqual(ROTATIONEN);
    expect(bestandFuerRolle(zukunftErg, sv).mandanten[0].rotationen[`ein-zukunft|${tag(1)}`]).toBeUndefined();

    const entwurf = lesen();
    entwurf.mandanten[0].rotationen[`zug-entwurf|${tag(-1)}`] = {
      id: "zug-entwurf", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: tag(-1), bis: null,
    };
    expect(zusammenfuehren(g, entwurf, sv).verweigert).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");

    /* 5. Ungültiges `bis` (nicht-Datum) wird in der Lesesicht fail-closed verworfen */
    const badBis = bestand({
      rotationen: {
        ...ROTATIONEN,
        [`ein-bad-bis|${HEUTE}`]: { id: "ein-bad-bis", personId: "b1", art: "einsatz", einheitId: "e1", von: HEUTE, bis: 99999999 },
      },
    });
    const rotBadBis = bestandFuerRolle(badBis, sv).mandanten[0].rotationen;
    expect(rotBadBis[`ein-bad-bis|${HEUTE}`]).toBeUndefined();
  });
});
