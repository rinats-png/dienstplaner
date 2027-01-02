/* ==========================================================================
   R15 / A-6 (Betreiberentscheidung 03.12.2026): „Pausierung bei der Leitung verlangen“ (WP-I16)

   CENTRIC_KI_BR_PAUSE bleibt AUS. Statt selbst zu pausieren, verlangt die Vertretung (Rolle `betriebsrat`) die Pausierung
   bei der Leitung. Geprüft durch den echten Schreibweg (zusammenfuehren) mit manipulierten Rümpfen:
   - nur der Betriebsrat des eigenen Betriebs verlangt; ein offenes Verlangen genügt (kein zweites, keine zweite Mitteilung);
   - nichts pausiert automatisch, kein Schalter wird gesetzt, Intelligence läuft weiter, bis die Leitung entscheidet;
   - die Leitung (nicht Demo) entscheidet „pausiert“ (nur mit tatsächlich gesetzter Pause) oder „abgelehnt“, Compare-and-set auf `nr`;
   - Mitteilung an die Leitung nur über den vorhandenen Weg (Server-Mitteilung in `nachrichten`, Zustellung durch den Server);
     ein Client kann sie weder fälschen noch unterdrücken;
   - Betriebsprotokoll ohne Person; die Sichten zeigen die Personenkennung des Mitglieds nicht (gespeichert und in der Serverspur
     steht sie wie bei der Pause selbst und allen Betriebsrat-Aktionen).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { intelligenceErlaubt, kiSteuerungProtokollZeilen, kiPauseAktiv, kiSteuerungSichtVoll } from "../server/lib/ki-steuerung.mjs";
import { ZUSTELLARTEN, nurVomServer, neueServermitteilungen } from "../server/lib/mitteilungen.mjs";
import { hinweis } from "../server/lib/zustellregeln.mjs";

const SCHALTER = "CENTRIC_KI_BR_PAUSE";
let vorher;
beforeAll(() => { vorher = process.env[SCHALTER]; process.env[SCHALTER] = "aus"; });   // A-6: expliziter Opt-out (Vorgabe seit 19.12.2026 AN)
afterAll(() => { if (vorher === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = vorher; });

const AN = { prozess: "an" };
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id = "m1", extra = {}) => ({ id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person(`${id}a1`, "mitarbeiter"), person(`${id}s1`, "subplaner"), person(`${id}r1`, "betriebsrat"), person(`${id}p1`, "planer"),
    person(`${id}l1`, "leitung"), person(`${id}l2`, "leitung"), person(`${id}lx`, "leitung", { status: "inaktiv" })],
  abweichungen: {}, einstellungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [], ...extra });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const SITZ = {
  leitung: { rolle: "leitung", person: "m1l1", betrieb: 0, mandantId: "m1" },
  planer: { rolle: "planer", person: "m1p1", betrieb: 0, mandantId: "m1" },
  kunde: { rolle: "kunde", person: null, betrieb: 0, mandantId: "m1" },
  subplaner: { rolle: "subplaner", person: "m1s1", betrieb: 0, mandantId: "m1" },
  mitarbeiter: { rolle: "mitarbeiter", person: "m1a1", betrieb: 0, mandantId: "m1" },
  betriebsrat: { rolle: "betriebsrat", person: "m1r1", betrieb: 0, mandantId: "m1" },
  betriebsratDemo: { rolle: "betriebsrat", person: "m1r1", betrieb: 0, mandantId: "m1", demo: true },
  betreiber: { rolle: "betreiber", person: null },
  leitungDemo: { rolle: "leitung", person: "m1l1", betrieb: 0, mandantId: "m1", demo: true },
};
const ANDERE = ["planer", "kunde", "subplaner", "mitarbeiter", "betreiber", "leitungDemo", "leitung", "betriebsratDemo"];

function schreibe(sitzKey, aendere, alt, index = 0) {
  const neu = kopie(alt);
  aendere(neu.mandanten[index], neu);
  /* Gesendet wird genau ein Betrieb (wie die Oberfläche); der Betriebsrat von m1 schickt im Mandantentest m2. */
  const e = zusammenfuehren(alt, { ...neu, mandanten: [neu.mandanten[index]] }, SITZ[sitzKey]);
  if (!e || e.verweigert) return { abgewiesen: true, grund: e && e.verweigert, bestand: alt };
  return { abgewiesen: false, bestand: e };
}
const setze = (k) => (m) => { m.einstellungen = { ...m.einstellungen, kiSteuerung: { ...((m.einstellungen || {}).kiSteuerung || {}), ...k } }; };
const KI = (b, i = 0) => (b.mandanten[i].einstellungen || {}).kiSteuerung || {};

/** Leitung hat vorbereitet: Hauptschalter an, F3 an, Frage „nein“ (Intelligence läuft). */
function bereit() {
  const b = { version: 9, stand: 1, mandanten: [betrieb("m1"), betrieb("m2")] };
  const r = schreibe("leitung", setze({ betrieb: { an: true }, funktionen: { F3: { an: true } }, betriebsratFrage: { antwort: "nein" } }), b);
  expect(r.abgewiesen, r.grund).toBe(false);
  expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", AN)).toBe(true);
  return r.bestand;
}
const verlangen = (nr) => setze({ pauseVerlangen: { status: "offen", ...(nr === undefined ? {} : { nr }) } });
function verlangt() {
  const r = schreibe("betriebsrat", verlangen(), bereit());
  expect(r.abgewiesen, r.grund).toBe(false);
  return r.bestand;
}

describe("A-6: Pausierung bei der Leitung verlangen (Schalter CENTRIC_KI_BR_PAUSE aus)", () => {
  it("der Betriebsrat verlangt: offenes Verlangen mit Serverstempel; nichts pausiert, kein Schalter gesetzt, Intelligence läuft weiter", () => {
    const b = bereit();
    const r = schreibe("betriebsrat", setze({ pauseVerlangen: { status: "offen", am: "1999", vonRolle: "leitung", vonPerson: "x", nr: 0 } }), b);
    expect(r.abgewiesen, r.grund).toBe(false);
    const v = KI(r.bestand).pauseVerlangen;
    expect(v).toMatchObject({ status: "offen", nr: 1, vonRolle: "betriebsrat", vonPerson: "m1r1" });
    expect(v.am).not.toBe("1999");
    expect(KI(r.bestand).pause).toBeUndefined();
    expect(KI(r.bestand).leitungPause).toBeUndefined();
    expect(KI(r.bestand).betrieb.an).toBe(true);
    expect(kiPauseAktiv(r.bestand.mandanten[0].einstellungen)).toBe(false);
    expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", AN)).toBe(true);
    expect(KI(r.bestand).protokoll.at(-1)).toMatchObject({ art: "pause-verlangt", vonRolle: "betriebsrat" });
    expect(kiSteuerungProtokollZeilen(b, r.bestand)).toEqual(["pause-verlangt betrieb (betriebsrat)"]);
  });

  it("mit dem Verlangen sendet der Betriebsrat sonst nichts: Pause, Hauptschalter, Funktionen und Frage bleiben", () => {
    const b = bereit();
    const r = schreibe("betriebsrat", setze({ pauseVerlangen: { status: "offen" }, pause: { aktiv: true }, leitungPause: { aktiv: true },
      betrieb: { an: false }, funktionen: { F3: { an: false } }, betriebsratFrage: { antwort: "ja" } }), b);
    expect(r.abgewiesen, r.grund).toBe(false);
    expect(KI(r.bestand).pauseVerlangen.status).toBe("offen");
    expect(KI(r.bestand).pause).toBeUndefined();
    expect(KI(r.bestand).leitungPause).toBeUndefined();
    expect(KI(r.bestand).betrieb.an).toBe(true);
    expect(KI(r.bestand).funktionen.F3.an).toBe(true);
    expect(KI(r.bestand).betriebsratFrage.antwort).toBe("nein");
    const ohne = kopie(b); ohne.mandanten[0].name = "anders";
    expect(zusammenfuehren(b, ohne, SITZ.betriebsrat)).toBeNull();                       // ohne Verlangen: weiter kein Schreibrecht
    expect(schreibe("betriebsrat", setze({ pause: { aktiv: true } }), b).abgewiesen).toBe(true);   // eigene Pause: weiter nur mit dem Schalter
  });

  it("Mitteilung an jede aktive Leitung des Betriebs über den vorhandenen Weg (Server-Mitteilung), sonst an niemanden", () => {
    const b = bereit();
    const r = schreibe("betriebsrat", verlangen(), b);
    const neu = r.bestand.mandanten[0].nachrichten.filter((n) => n.art === "kiPauseVerlangt");
    expect(neu.map((n) => n.personId).sort()).toEqual(["m1l1", "m1l2"]);
    for (const n of neu) {
      expect(n.quelle).toMatchObject({ art: "kiPauseVerlangen", nr: 1 });
      expect(nurVomServer(n)).toBe(true);
      expect(JSON.stringify(n)).not.toContain("m1r1");                                   // kein Name, keine Kennung des Mitglieds
      expect(JSON.stringify(n)).not.toContain("Vm1r1");
    }
    expect(neueServermitteilungen(b.mandanten[0], r.bestand.mandanten[0]).sort()).toEqual(neu.map((n) => n.id).sort());
    expect(ZUSTELLARTEN.kiPauseVerlangt).toBeDefined();
    expect(hinweis(neu[0]).titel).not.toBe("Neue Mitteilung");
    expect(r.bestand.mandanten[1].nachrichten).toEqual([]);
  });

  it("ein offenes Verlangen genügt: kein zweites, keine zweite Mitteilung", () => {
    const b = verlangt();
    const nachher = schreibe("betriebsrat", verlangen(1), b);
    expect(KI(nachher.bestand).pauseVerlangen.nr).toBe(1);
    expect(nachher.bestand.mandanten[0].nachrichten.filter((n) => n.art === "kiPauseVerlangt")).toHaveLength(2);
  });

  it("Review Low 1: bei laufender Pause (Leitung oder Betriebsrat) lehnt der Server ein neues Verlangen ab; ohne Pause wieder möglich", () => {
    const b = schreibe("leitung", setze({ leitungPause: { aktiv: true } }), bereit()).bestand;
    const r = schreibe("betriebsrat", verlangen(), b);
    expect(r.abgewiesen).toBe(true);
    expect(KI(r.bestand).pauseVerlangen).toBeUndefined();
    expect(r.bestand.mandanten[0].nachrichten.filter((n) => n.art === "kiPauseVerlangt")).toEqual([]);
    const lp = KI(b).leitungPause;
    const frei = schreibe("leitung", setze({ leitungPause: { aktiv: false, am: lp.am, nr: lp.nr } }), b).bestand;
    expect(KI(schreibe("betriebsrat", verlangen(), frei).bestand).pauseVerlangen.status).toBe("offen");
    /* ein bloßes Rücksenden (kein neues Verlangen) bleibt bei laufender Pause ohne Absage */
    const echo = schreibe("betriebsrat", setze({ pauseVerlangen: { status: "abgelehnt", nr: 0 } }), b);
    expect(echo.abgewiesen).toBe(true);                        // ohne Änderung: wie bisher kein Schreibrecht (null)
    expect(echo.grund).toBeFalsy();
  });

  it("nur der Betriebsrat (nicht Demo) verlangt — Leitung, Planung, Kundenrolle, Schichtverantwortung, Beschäftigte, Betreiber nie", () => {
    const b = bereit();
    for (const k of ANDERE) {
      const r = schreibe(k, verlangen(), b);
      expect(KI(r.bestand).pauseVerlangen, k).toBeUndefined();
      expect(r.bestand.mandanten[0].nachrichten.filter((n) => n.art === "kiPauseVerlangt"), k).toEqual([]);
    }
  });

  it("Mandantentrennung: der Betriebsrat von m1 verlangt nie im Betrieb m2", () => {
    const b = bereit();
    const r = schreibe("betriebsrat", verlangen(), b, 1);
    expect(KI(r.bestand, 1).pauseVerlangen).toBeUndefined();
    expect(KI(r.bestand, 0).pauseVerlangen).toBeUndefined();
    expect(r.bestand.mandanten[1].nachrichten).toEqual([]);
  });

  it("ein Client fälscht die Mitteilung nicht und unterdrückt sie nicht (Kennung und Art nur vom Server)", () => {
    expect(nurVomServer({ id: "n-kipause-m1-1-m1l1", art: "aushang" })).toBe(true);
    expect(nurVomServer({ id: "x", art: "kiPauseVerlangt" })).toBe(true);
  });

  it("die Leitung lehnt ab: Compare-and-set auf nr, Stempel vom Server, keine Pause; danach kann der Betriebsrat neu verlangen", () => {
    const b = verlangt();
    const blind = schreibe("leitung", setze({ pauseVerlangen: { status: "abgelehnt" } }), b);
    expect(KI(blind.bestand).pauseVerlangen.status).toBe("offen");
    const alt = schreibe("leitung", setze({ pauseVerlangen: { status: "abgelehnt", nr: 0 } }), b);
    expect(KI(alt.bestand).pauseVerlangen.status).toBe("offen");
    const r = schreibe("leitung", setze({ pauseVerlangen: { status: "abgelehnt", nr: 1 } }), b);
    expect(r.abgewiesen, r.grund).toBe(false);
    expect(KI(r.bestand).pauseVerlangen).toMatchObject({ status: "abgelehnt", nr: 2, vonRolle: "leitung", vonPerson: "m1l1" });
    expect(KI(r.bestand).leitungPause).toBeUndefined();
    expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", AN)).toBe(true);
    expect(KI(r.bestand).protokoll.at(-1)).toMatchObject({ art: "pause-verlangen-abgelehnt", vonRolle: "leitung" });
    /* Eine veraltete Kopie des Betriebsrats (offen, nr 1) erzeugt kein neues Verlangen; ein neues nennt den gesehenen Stand. */
    expect(KI(schreibe("betriebsrat", verlangen(1), r.bestand).bestand).pauseVerlangen.status).toBe("abgelehnt");
    const neu = schreibe("betriebsrat", verlangen(2), r.bestand);
    expect(KI(neu.bestand).pauseVerlangen).toMatchObject({ status: "offen", nr: 3 });
  });

  it("die Leitung pausiert: nur zusammen mit ihrer eigenen, ausdrücklich gesetzten Pause — die Entscheidung allein pausiert nichts", () => {
    const b = verlangt();
    const ohne = schreibe("leitung", setze({ pauseVerlangen: { status: "pausiert", nr: 1 } }), b);
    expect(ohne.abgewiesen).toBe(true);
    expect(KI(ohne.bestand).pauseVerlangen.status).toBe("offen");
    const r = schreibe("leitung", setze({ leitungPause: { aktiv: true }, pauseVerlangen: { status: "pausiert", nr: 1 } }), b);
    expect(r.abgewiesen, r.grund).toBe(false);
    expect(KI(r.bestand).pauseVerlangen).toMatchObject({ status: "pausiert", nr: 2, vonRolle: "leitung" });
    expect(KI(r.bestand).leitungPause).toMatchObject({ aktiv: true, vonRolle: "leitung" });
    expect(KI(r.bestand).pause).toBeUndefined();                                            // keine Betriebsrat-Pause, keine Konten-Sperre
    expect(intelligenceErlaubt(r.bestand.mandanten[0], "F3", "leitung", AN)).toBe(false);
    expect(KI(r.bestand).protokoll.map((x) => x.art).slice(-2)).toEqual(["leitungspause-gesetzt", "pause-verlangen-pausiert"]);
  });

  it("entscheiden darf nur die Leitung (nicht Demo)", () => {
    const b = verlangt();
    for (const k of ["planer", "kunde", "subplaner", "mitarbeiter", "betreiber", "leitungDemo", "betriebsrat"]) {
      const r = schreibe(k, setze({ pauseVerlangen: { status: "abgelehnt", nr: 1 } }), b);
      expect(KI(r.bestand).pauseVerlangen.status, k).toBe("offen");
    }
  });

  it("Sichten: der Betriebsrat sieht den Status ohne Personenkennung; die Leitung sieht nicht, welches Mitglied verlangt hat; Rücksenden ändert nichts", () => {
    const b = verlangt();
    const br = bestandFuerRolle(b, SITZ.betriebsrat).mandanten[0].einstellungen.kiSteuerung;
    expect(br.pauseVerlangen).toMatchObject({ status: "offen", nr: 1, vonRolle: "betriebsrat" });
    expect(br.pauseVerlangen.vonPerson).toBeUndefined();
    const voll = kiSteuerungSichtVoll(b.mandanten[0].einstellungen).kiSteuerung;
    expect(voll.pauseVerlangen.vonPerson).toBeUndefined();
    const lg = JSON.parse(JSON.stringify(bestandFuerRolle(b, SITZ.leitung)));
    expect(lg.mandanten[0].einstellungen.kiSteuerung.pauseVerlangen.vonPerson).toBeUndefined();
    const zurueck = zusammenfuehren(b, lg, SITZ.leitung);
    expect(zurueck && !zurueck.verweigert, zurueck && zurueck.verweigert).toBe(true);
    expect(KI(zurueck).pauseVerlangen).toEqual(KI(b).pauseVerlangen);
    const brZurueck = JSON.parse(JSON.stringify(bestandFuerRolle(b, SITZ.betriebsrat)));
    expect(zusammenfuehren(b, brZurueck, SITZ.betriebsrat)).toBeNull();
  });

  /* Koordinator 03.12.: Der Betriebsrat erfährt genau einen Wahrheitswert — ob seine eigene Pause wirkt (CENTRIC_KI_BR_PAUSE genau
     „true“) —, damit die Oberfläche keinen Knopf zeigt, der immer mit 403 endet. Nichts sonst über die Konfiguration; nie gespeichert. */
  it("Sicht des Betriebsrats: Merkmal brPauseWirkt (nur genau „true“), sonst nichts; andere Rollen sehen es nicht; es wird nie gespeichert", () => {
    const merkmal = (wert, b = bereit()) => {
      const v = process.env[SCHALTER];
      if (wert === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = wert;
      try { return bestandFuerRolle(b, SITZ.betriebsrat).mandanten[0].einstellungen.kiSteuerung; } finally {
        if (v === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = v;
      }
    };
    expect(merkmal(undefined).brPauseWirkt).toBe(true);
    expect(merkmal("an").brPauseWirkt).toBe(true);
    expect(merkmal("true").brPauseWirkt).toBe(true);
    expect(merkmal("aus").brPauseWirkt).toBe(false);
    for (const w of ["TRUE", "1", "ja", " true", ""]) expect(merkmal(w).brPauseWirkt, w).toBe(true);
    /* ohne gespeicherte Steuerung bleibt die Sicht unverändert (Golden-Hash der Rollensichten); die Oberfläche liest „fehlt“ als „wirkt nicht“ */
    const leer = { version: 9, stand: 1, mandanten: [betrieb("m1")] };
    expect(merkmal("true", leer)).toBeUndefined();
    /* das Merkmal ist der einzige Zusatz: ohne es gleicht die Sicht der bisherigen */
    const gleicherStand = bereit();
    const mitW = merkmal("an", gleicherStand); const ohneW = merkmal("aus", gleicherStand);
    const { brPauseWirkt: _a, ...restA } = mitW; const { brPauseWirkt: _b, ...restB } = ohneW;   // eslint-disable-line no-unused-vars
    expect(restA).toEqual(restB);
    const b = bereit();
    for (const k of ["leitung", "planer", "kunde"]) {
      const s = bestandFuerRolle(b, SITZ[k]).mandanten[0].einstellungen.kiSteuerung;
      expect(s && Object.hasOwn(s, "brPauseWirkt"), k).toBe(false);
    }
    /* Rücksenden mit Merkmal: kein Schreibrecht, nichts gespeichert; ein mitgeschicktes Merkmal der Leitung bleibt wirkungslos. */
    const zurueck = JSON.parse(JSON.stringify(bestandFuerRolle(b, SITZ.betriebsrat)));
    expect(zusammenfuehren(b, zurueck, SITZ.betriebsrat)).toBeNull();
    const r = schreibe("leitung", setze({ brPauseWirkt: true }), b);
    expect(Object.hasOwn(KI(r.bestand), "brPauseWirkt")).toBe(false);
    const v = schreibe("betriebsrat", setze({ pauseVerlangen: { status: "offen" }, brPauseWirkt: true }), b);
    expect(Object.hasOwn(KI(v.bestand), "brPauseWirkt")).toBe(false);
  });
});
