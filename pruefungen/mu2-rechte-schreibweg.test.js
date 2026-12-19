/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Rechte und Schreibweg (server/lib/rechte.mjs)

   Jede Prüfung hier tötet mindestens einen Mutanten, den die bisherigen Prüfungen überleben ließen (interner Prüfbericht,
   Mutantenkennungen im Kommentar je Block). Synthetische Daten, nur die reinen Funktionen von rechte.mjs.

   Maßstab: nicht die Wortlaut der Absage, sondern die Wirkung — der Wert kommt nie in den gespeicherten Stand, oder der
   Server verweigert. Die berechtigte Rolle bekommt je Block die Gegenprobe (sie darf es).
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect } from "vitest";
import { MATRIX, darf, darfPlanFreigeben, schreibumfang, abschlussRecht, zusammenfuehren, rollenwechselErlaubt, wirksameRolle,
  eigenerMandant, gespeicherterBetrieb, sitzungsRolleBekannt, ROLLEN_VERGEBBAR, rolleVergebbar, BEKANNTE_ROLLEN }
  from "../server/lib/rechte.mjs";
import { TEXTIMPORT_PROTOKOLLTEXT } from "../server/lib/import/org.mjs";

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("a1"), person("a2"), person("s1", "subplaner", { bereich: "e1" }), person("p1", "planer"), person("l1", "leitung"), person("r1", "betriebsrat")],
  abweichungen: {}, einstellungen: {}, abwesenheiten: [], krankmeldungen: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [],
  nachrichten: [], protokoll: [], ...extra });
const bestand = (m = betrieb()) => ({ version: 9, stand: 1, session: null, mandanten: [m] });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const SITZ = {
  leitung: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  planer: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  subplaner: { rolle: "subplaner", person: "s1", betrieb: 0, mandantId: "m1" },
  mitarbeiter: { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" },
  betriebsrat: { rolle: "betriebsrat", person: "r1", betrieb: 0, mandantId: "m1" },
};
const schreibe = (rolle, aendere, alt = bestand(), sitzung = SITZ[rolle]) => {
  const neu = kopie(alt); aendere(neu.mandanten[0]);
  return zusammenfuehren(alt, neu, sitzung);
};
/** Ergebnis: wurde der Wert gespeichert? Eine Absage zählt als „nicht gespeichert“. */
const gespeichert = (r, lesen, soll) => !r || !!r.verweigert ? false : JSON.stringify(lesen(r.mandanten[0])) === JSON.stringify(soll);

/* R03/R04/R18: Der Riegel hängt nicht an der Tabelle. MATRIX ist ein Datenobjekt; jemand kann einer Rolle ein Recht
   „versehentlich“ hineinschreiben — die Riegel in darf() und darfPlanFreigeben() müssen auch dann halten. */
describe("MU2: Riegel hinter der Rechtetabelle", () => {
  const mitRecht = (rolle, recht, f) => {
    MATRIX[rolle].push(recht);
    try { return f(); } finally { MATRIX[rolle].pop(); }
  };
  it("Betriebsrat: auch ein versehentlich eingetragenes Änderungs-, Genehmigungs-, Vergabe- oder Veröffentlichungsrecht wirkt nicht", () => {
    for (const recht of ["plan.edit.all", "shift.edit", "req.approve.all", "roles.assign", "plan.publish", "org.edit"])
      expect(mitRecht("betriebsrat", recht, () => darf("betriebsrat", recht)), recht).toBe(false);
    expect(darf("betriebsrat", "plan.view.all")).toBe(true);
  });
  it("darfPlanFreigeben verlangt zusätzlich den vollen Schreibumfang: ein eingetragenes plan.publish macht keine Rolle freigabeberechtigt", () => {
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"])
      expect(mitRecht(rolle, "plan.publish", () => darfPlanFreigeben(rolle)), rolle).toBe(false);
    expect(darfPlanFreigeben("leitung")).toBe(true);
    expect(darfPlanFreigeben("planer")).toBe(true);
  });
  it("darfPlanFreigeben: nur mit dem Recht plan.publish (Rolle mit vollem Schreibumfang ohne das Recht: nein)", () => {
    expect(darfPlanFreigeben("kunde")).toBe(false);
    expect(darfPlanFreigeben("betreiber")).toBe(false);
    expect(darfPlanFreigeben("gast")).toBe(false);
    expect(darfPlanFreigeben(undefined)).toBe(false);
  });
});

/* R02: Eine Rolle, die es nicht gibt, hat keine Rechte — auch nicht die der Leitung. */
describe("MU2: darf(): unbekannte Rolle hat kein Recht", () => {
  it.each(["gast", "", "Leitung", "freigabe", undefined, null])("darf(%j, …) ist nie wahr", (rolle) => {
    for (const recht of ["plan.view.own", "plan.edit.all", "org.edit", "roles.assign", "plan.publish"]) expect(darf(rolle, recht), `${rolle}/${recht}`).toBe(false);
  });
});

/* R24, R20-R22: Monatsabschluss und Lohnexport — Aktionen und Rollen. Die Planung (staff.edit, aber nicht org.edit) darf
   abschließen, aber weder wiederöffnen noch den Lohnexport bestätigen/freigeben, noch eine Korrekturrevision beginnen. */
describe("MU2: abschlussRecht", () => {
  const NUR_LEITUNG = ["wiederoeffnen", "lohnexport", "lohnexport-freigeben", "korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen",
    "klaerung-oeffnen", "klaerung-vermerken", "klaerung-schliessen"];
  it("Leitung und Altrolle: alle Aktionen; Planung: nur Abschließen", () => {
    for (const a of ["abschliessen", ...NUR_LEITUNG]) expect(abschlussRecht("leitung", a), `leitung ${a}`).toBe(true);
    expect(abschlussRecht("planer", "abschliessen")).toBe(true);
    for (const a of NUR_LEITUNG) expect(abschlussRecht("planer", a), `planer ${a}`).toBe(false);
  });
  it("keine andere Rolle, keine unbekannte Rolle, keine unbekannte Aktion", () => {
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "gast", "", null, undefined])
      for (const a of ["abschliessen", ...NUR_LEITUNG]) expect(abschlussRecht(rolle, a), `${rolle} ${a}`).toBe(false);
    for (const a of ["", "löschen", "abschliessen ", "toString"]) expect(abschlussRecht("leitung", a), `leitung ${a}`).toBe(false);
  });
  it("auch ein versehentlich eingetragenes staff.edit/org.edit macht keine Rolle ohne vollen Schreibumfang abschlussberechtigt", () => {
    MATRIX.subplaner.push("staff.edit", "org.edit");
    try { expect(abschlussRecht("subplaner", "abschliessen")).toBe(false); expect(abschlussRecht("subplaner", "wiederoeffnen")).toBe(false); }
    finally { MATRIX.subplaner.pop(); MATRIX.subplaner.pop(); }
  });
});

/* R25-R28: Welche Rolle gilt? Die der Person im Betrieb — aber nur, wenn es eine Rolle gibt, und nie für Betreiber und
   Sicherungsschlüssel; die Person wird über ihre Kennung gefunden, nicht über ihre Stelle. */
describe("MU2: wirksameRolle", () => {
  const b = bestand();
  it("die Rolle der gebundenen Person im Betrieb gilt (nicht die erste Person)", () => {
    expect(wirksameRolle({ rolle: "leitung", person: "a2", betrieb: 0, mandantId: "m1" }, b)).toBe("mitarbeiter");
    expect(wirksameRolle({ rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m1" }, b)).toBe("planer");
    expect(wirksameRolle({ rolle: "mitarbeiter", person: "l1", betrieb: 0, mandantId: "m1" }, b)).toBe("leitung");
  });
  it("Betreiber und Sicherungsschlüssel behalten ihre Rolle, auch mit einer Personenkennung im Betrieb", () => {
    expect(wirksameRolle({ rolle: "betreiber", person: "a1", betrieb: 0, mandantId: "m1" }, b)).toBe("betreiber");
    expect(wirksameRolle({ rolle: "leitung", person: "a1", nurSicherung: true, betrieb: 0, mandantId: "m1" }, b)).toBe("leitung");
  });
  it("eine Person mit einer Rolle, die es nicht gibt, hebt die Rolle der Sitzung nicht auf", () => {
    const m = betrieb({ personen: [person("x1", "gast"), person("l1", "leitung")] });
    expect(wirksameRolle({ rolle: "mitarbeiter", person: "x1", betrieb: 0, mandantId: "m1" }, bestand(m))).toBe("mitarbeiter");
    const n = betrieb({ personen: [person("x2", "betreiber")] });
    expect(wirksameRolle({ rolle: "mitarbeiter", person: "x2", betrieb: 0, mandantId: "m1" }, bestand(n))).toBe("mitarbeiter");
  });
  it("keine Sitzung: keine Rolle", () => { expect(wirksameRolle(null, b)).toBeNull(); });
});

/* R29/R30/R31: Rollenlisten. */
describe("MU2: Rollenlisten", () => {
  it("die Vertretungsrolle `freigabe` und die Altrolle `kunde` sind keine vergebbaren Rollen; `freigabe` ist nicht einmal bekannt", () => {
    expect(rolleVergebbar("kunde")).toBe(false);
    expect([...ROLLEN_VERGEBBAR]).not.toContain("kunde");
    expect([...ROLLEN_VERGEBBAR].sort()).toEqual(["betreiber", "betriebsrat", "leitung", "mitarbeiter", "planer", "subplaner"]);
    expect(BEKANNTE_ROLLEN).not.toContain("freigabe");
    expect(BEKANNTE_ROLLEN).toContain("kunde");
  });
  it("eine Sitzung ohne Rolle (undefined, null, leer) gilt nicht als bekannt", () => {
    for (const r of [undefined, null, "", 0, false, "gast", "freigabe"]) expect(sitzungsRolleBekannt(r), String(r)).toBe(false);
    expect(zusammenfuehren(bestand(), bestand(), { person: "l1", betrieb: 0, mandantId: "m1" })).toBeNull();
    expect(zusammenfuehren(bestand(), bestand(), { rolle: "freigabe", person: "l1", betrieb: 0, mandantId: "m1" })).toBeNull();
  });
});

/* R54, R44-R45, R47 (Mandantenbindung am Schreibweg): Findet die Sitzung keinen eindeutigen Betrieb, wird nicht in einen
   anderen geschrieben. */
describe("MU2: Schreiben ohne eindeutigen Betrieb der Sitzung", () => {
  const zwei = () => ({ version: 9, stand: 1, session: null, mandanten: [betrieb({ id: "m1" }), betrieb({ id: "m2", name: "Fremd" })] });
  const aenderung = (b) => { const n = kopie(b); n.mandanten[1].name = "Geändert"; return n; };
  it("unbekannte Betriebskennung: Absage, nichts gespeichert (nicht der erste Betrieb)", () => {
    const alt = zwei();
    const neu = kopie(alt); neu.mandanten = [{ ...neu.mandanten[0], name: "Geändert" }];
    const r = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "gibt-es-nicht" });
    expect(r && r.verweigert).toBeTruthy();
  });
  it("Kennung und Stelle widersprechen sich: Absage", () => {
    const alt = zwei();
    const neu = kopie(alt); neu.mandanten = [{ ...neu.mandanten[1], name: "Geändert" }];
    const r = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m2" });
    expect(r && r.verweigert).toBeTruthy();
    const ok = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1", betrieb: 1, mandantId: "m2" });
    expect(ok && ok.verweigert, "Gegenprobe: dieselbe Kennung an der richtigen Stelle").toBeFalsy();
    expect(ok.mandanten[1].name).toBe("Geändert");
  });
  it("mehrere Betriebe und eine Stelle ausserhalb der Liste: Absage statt Raten", () => {
    const alt = zwei();
    const neu = kopie(alt); neu.mandanten = [{ ...neu.mandanten[0], name: "Geändert" }];
    for (const stelle of [2, 7, -1]) {
      const r = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1", betrieb: stelle });
      expect(r && r.verweigert, `Stelle ${stelle}`).toBeTruthy();
    }
    const ohne = zusammenfuehren(alt, neu, { rolle: "leitung", person: "l1" });
    expect(ohne && ohne.mandanten[0].name, "ohne Kennung und Stelle gilt die Stelle 0 (wie dokumentiert)").toBe("Geändert");
  });
  it("Mitarbeiter-Weg: ohne eindeutigen Betrieb bleibt der gespeicherte Stand unverändert", () => {
    const alt = zwei();
    const neu = kopie(alt); neu.mandanten = [{ ...neu.mandanten[0], personen: neu.mandanten[0].personen.map((p) => (p.id === "a1" ? { ...p, telefon: "123" } : p)) }];
    const r = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "a1", betrieb: 5, mandantId: "gibt-es-nicht" });
    expect(JSON.stringify(r)).toBe(JSON.stringify(alt));
    void aenderung;
  });
  it("rollenwechselErlaubt: ein Zugang ohne eindeutigen Betrieb darf keine Rolle vergeben", () => {
    const alt = zwei();
    const neu = kopie(alt); neu.mandanten[0].personen.find((p) => p.id === "a1").rolle = "leitung";
    const r = rollenwechselErlaubt(alt, neu, { rolle: "planer", person: "p1", betrieb: 5, mandantId: "gibt-es-nicht" });
    expect(r.ok).toBe(false);
  });
});

/* R50: Die Rangprüfung der Rollenvergabe entscheidet. */
describe("MU2: rollenwechselErlaubt", () => {
  it("die Planung darf weder die Leitung vergeben noch sich selbst hochstufen; die Leitung darf eine Planung vergeben", () => {
    const alt = bestand();
    const aufLeitung = kopie(alt); aufLeitung.mandanten[0].personen.find((p) => p.id === "a1").rolle = "leitung";
    expect(rollenwechselErlaubt(alt, aufLeitung, SITZ.planer).ok).toBe(false);
    const selbst = kopie(alt); selbst.mandanten[0].personen.find((p) => p.id === "p1").rolle = "leitung";
    expect(rollenwechselErlaubt(alt, selbst, SITZ.planer).ok).toBe(false);
    const aufPlaner = kopie(alt); aufPlaner.mandanten[0].personen.find((p) => p.id === "a1").rolle = "planer";
    expect(rollenwechselErlaubt(alt, aufPlaner, SITZ.leitung).ok).toBe(true);
  });
  it("Die Altrolle kunde zählt als Leitung und hat dieselbe Vergabehöhe, nicht mehr", () => {
    const alt = bestand();
    const aufLeitung = kopie(alt); aufLeitung.mandanten[0].personen.find((p) => p.id === "a1").rolle = "leitung";
    const kunde = { rolle: "kunde", person: null, betrieb: 0, mandantId: "m1" };
    const r = rollenwechselErlaubt(alt, aufLeitung, kunde);
    expect(r.ok, "wie die Leitung: eine Leitung darf nicht oberhalb der eigenen vergeben (gleicher Rang)").toBe(false);
    const aufPlaner = kopie(alt); aufPlaner.mandanten[0].personen.find((p) => p.id === "a1").rolle = "planer";
    expect(rollenwechselErlaubt(alt, aufPlaner, kunde).ok).toBe(true);
  });
  it("Altweg der Ersteinrichtung nur mit dem Vermerk des Servers an der Sitzung", () => {
    const alt = bestand(betrieb({ personen: [] }));
    const neu = kopie(alt); neu.mandanten[0].personen = [person("n1", "leitung")];
    expect(rollenwechselErlaubt(alt, neu, { rolle: "planer", person: null, betrieb: 0, mandantId: "m1" }).ok, "ohne Vermerk").toBe(false);
    expect(rollenwechselErlaubt(alt, neu, { rolle: "planer", person: null, betrieb: 0, mandantId: "m1", ersteinrichtungAltweg: "true" }).ok, "Vermerk nicht genau true").toBe(false);
    expect(rollenwechselErlaubt(alt, neu, { rolle: "planer", person: null, betrieb: 0, mandantId: "m1", ersteinrichtungAltweg: true }).ok, "mit Vermerk").toBe(true);
  });
});

/* R57-R60, R62-R64: Felder, die nur bestimmte Rollen ändern. */
describe("MU2: Schreibweg — Felder mit eigenem Recht", () => {
  it("Dienstarten: Schichtverantwortung ändert sie nicht; Planung und Leitung schon", () => {
    const neueDienstart = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "X", name: "Neu", start: "10:00", ende: "18:00" }];
    const f = (m) => { m.dienstarten = neueDienstart; };
    expect(gespeichert(schreibe("subplaner", f), (m) => m.dienstarten, neueDienstart), "subplaner").toBe(false);
    expect(schreibe("subplaner", f).verweigert, "subplaner: Absage mit Grund, nicht stilles Verwerfen").toMatch(/Dienstarten/);
    for (const r of ["planer", "leitung"]) expect(gespeichert(schreibe(r, f), (m) => m.dienstarten, neueDienstart), r).toBe(true);
  });
  it("Zuschlagsregeln: nur die Leitung; die Planung nicht (weder gespeichert noch durchgelassen)", () => {
    const regeln = [{ id: "z1", art: "nacht", von: "22:00", bis: "06:00", prozent: 25 }];
    const f = (m) => { m.zuschlaege = regeln; };
    expect(gespeichert(schreibe("planer", f), (m) => m.zuschlaege, regeln), "planer").toBe(false);
    expect(gespeichert(schreibe("subplaner", f), (m) => m.zuschlaege, regeln), "subplaner").toBe(false);
    expect(gespeichert(schreibe("leitung", f), (m) => m.zuschlaege, regeln), "leitung").toBe(true);
  });
  it("Einstufung einer Einheit (PpUG): nur die Leitung", () => {
    const f = (m) => { m.einheiten[0].ppugvBereich = "intensiv"; };
    expect(gespeichert(schreibe("planer", f), (m) => m.einheiten[0].ppugvBereich, "intensiv"), "planer").toBe(false);
    expect(gespeichert(schreibe("leitung", f), (m) => m.einheiten[0].ppugvBereich, "intensiv"), "leitung").toBe(true);
  });
  it("Bedarf je Einheit: Schichtverantwortung nicht; Planung und Leitung schon", () => {
    const bedarf = { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } };
    const f = (m) => { m.einheiten[0].bedarf = bedarf; };
    expect(gespeichert(schreibe("subplaner", f), (m) => m.einheiten[0].bedarf, bedarf), "subplaner").toBe(false);
    expect(schreibe("subplaner", f).verweigert, "subplaner: Absage mit Grund").toMatch(/Bedarf/);
    for (const r of ["planer", "leitung"]) expect(gespeichert(schreibe(r, f), (m) => m.einheiten[0].bedarf, bedarf), r).toBe(true);
  });
  it("Textimport legt Einheiten nur mit org.edit an: die Planung bekommt eine Absage, die Leitung nicht", () => {
    const f = (m) => {
      m.einheiten.push({ id: "e-neu", name: "Neu" });
      m.protokoll = [{ id: "pr-neu", zeit: "15.12.2026 08:00", text: TEXTIMPORT_PROTOKOLLTEXT }];
    };
    expect(schreibe("planer", f).verweigert, "planer").toBeTruthy();
    const l = schreibe("leitung", f);
    expect(l.verweigert, "leitung").toBeFalsy();
    expect(l.mandanten[0].einheiten.map((e) => e.id)).toContain("e-neu");
  });
  it("Anonymisieren nur mit Datenschutzrecht (org.edit); Anonymisierung ist nicht umkehrbar", () => {
    const anonym = (m) => { m.personen.find((p) => p.id === "a2").anonym = true; };
    expect(gespeichert(schreibe("planer", anonym), (m) => m.personen.find((p) => p.id === "a2").anonym, true), "planer").toBe(false);
    expect(gespeichert(schreibe("leitung", anonym), (m) => m.personen.find((p) => p.id === "a2").anonym, true), "leitung").toBe(true);
    const schonAnonym = bestand(betrieb({ personen: betrieb().personen.map((p) => (p.id === "a2" ? { ...p, anonym: true } : p)) }));
    for (const rolle of ["leitung", "planer"]) {
      const zurueck = schreibe(rolle, (m) => { m.personen.find((p) => p.id === "a2").anonym = false; }, schonAnonym);
      expect(zurueck.verweigert, rolle).toBeTruthy();
      const fehlt = schreibe(rolle, (m) => { delete m.personen.find((p) => p.id === "a2").anonym; }, schonAnonym);
      expect(fehlt.verweigert, `${rolle} (Feld entfernt)`).toBeTruthy();
    }
  });
});

/* R61: Mitteilungen „Plan freigegeben/geändert“ als Server-Mitteilung: nur wer freigeben darf. */
describe("MU2: schreibumfang", () => {
  it("jede Rolle hat genau ihren Umfang", () => {
    expect(schreibumfang("leitung")).toBe("voll");
    expect(schreibumfang("planer")).toBe("voll");
    expect(schreibumfang("kunde")).toBe("voll");
    expect(schreibumfang("subplaner")).toBe("einheit");
    expect(schreibumfang("mitarbeiter")).toBe("eigenes");
    expect(schreibumfang("betreiber")).toBe("betreiber");
    for (const r of ["betriebsrat", "gast", "", undefined, null, "freigabe"]) expect(schreibumfang(r), String(r)).toBe("nein");
  });
});

describe("MU2: gespeicherterBetrieb (Ort des Schreibens)", () => {
  const zwei = { mandanten: [{ id: "m1", name: "Eins" }, { id: "m2", name: "Zwei" }] };
  it("derselbe Betrieb wie beim Lesen; ohne Zuordnung kein Ort (kein Rückfall auf den ersten Betrieb)", () => {
    expect(gespeicherterBetrieb(zwei, { mandantId: "m2", betrieb: 1 })).toEqual({ index: 1, betrieb: zwei.mandanten[1] });
    expect(gespeicherterBetrieb(zwei, { mandantId: "m9", betrieb: 0 }), "unbekannte Kennung").toBeNull();
    expect(gespeicherterBetrieb(zwei, { mandantId: "m2", betrieb: 0 }), "Kennung und Stelle widersprechen sich").toBeNull();
    expect(gespeicherterBetrieb(zwei, { betrieb: 7 }), "Stelle ausserhalb").toBeNull();
    expect(gespeicherterBetrieb({ mandanten: [{ id: "m1" }, { id: "m1" }] }, { mandantId: "m1" }), "doppelte Kennung").toBeNull();
    expect(gespeicherterBetrieb({ mandanten: [] }, { betrieb: 0 })).toBeNull();
    expect(gespeicherterBetrieb(null, { betrieb: 0 })).toBeNull();
  });
});

describe("MU2: eigenerMandant", () => {
  const zwei = { mandanten: [{ id: "m1" }, { id: "m2" }] };
  it("Kennung vor Position; doppelte oder unbekannte Kennung ergibt keinen Betrieb", () => {
    expect(eigenerMandant(zwei, { mandantId: "m2", betrieb: 1 }).id).toBe("m2");
    expect(eigenerMandant(zwei, { mandantId: "m2" }).id).toBe("m2");
    expect(eigenerMandant(zwei, { mandantId: "m2", betrieb: 0 })).toBeNull();
    expect(eigenerMandant(zwei, { mandantId: "m3", betrieb: 0 })).toBeNull();
    expect(eigenerMandant({ mandanten: [{ id: "m1" }, { id: "m1" }] }, { mandantId: "m1" })).toBeNull();
  });
  it("ohne Kennung gilt die Position; ausserhalb der Liste und bei mehreren Betrieben ohne Position: kein Raten", () => {
    expect(eigenerMandant(zwei, { betrieb: 1 }).id).toBe("m2");
    expect(eigenerMandant(zwei, { betrieb: 2 })).toBeFalsy();
    expect(eigenerMandant(zwei, { betrieb: -1 })).toBeFalsy();
    expect(eigenerMandant(zwei, { betrieb: 1.5 })).toBeNull();
    expect(eigenerMandant({ mandanten: [{ id: "m1" }] }, { betrieb: 0 }).id).toBe("m1");
    expect(eigenerMandant({ mandanten: [{ id: "m1" }] }, { mandantId: "x" })).toBeNull();
    /* R45: eine Liste mit genau einem Betrieb ist eindeutig, auch bei einer Stelle ausserhalb (Sicht, Übermittlung); bei mehreren nicht */
    expect(eigenerMandant({ mandanten: [{ id: "m1" }] }, { betrieb: 5 }).id).toBe("m1");
    expect(eigenerMandant(zwei, { betrieb: 5 })).toBeFalsy();
  });
});

/* R69-R74: Eingaben, die die Leitung falsch macht, bekommen eine Absage mit Grund — nichts wird gespeichert; Eingaben ohne das
   Recht (Planung) sind wirkungslos. Die Absage-Pfade der Einzelregeln hängen je an einer Zeile `if (x.grund) return …`. */
describe("MU2: Schreibweg — Absage ungültiger Eingaben der Leitung", () => {
  const einst = (m, o) => { m.einstellungen = { ...m.einstellungen, ...o }; };
  it("Standortprüfung: einschalten nur mit ausdrücklicher Bestätigung (Leitung), nie durch die Planung", () => {
    const ohne = schreibe("leitung", (m) => einst(m, { geoPruefung: true }));
    expect(ohne.verweigert).toMatch(/Bestätigung/);
    const mit = schreibe("leitung", (m) => einst(m, { geoPruefung: true, geoPruefungBestaetigt: true }));
    expect(mit.verweigert).toBeFalsy();
    expect(mit.mandanten[0].einstellungen.geoPruefung).toBe(true);
    expect(mit.mandanten[0].einstellungen.geoPruefungBestaetigt, "die Bestätigung gilt nur für diese Anfrage").toBeUndefined();
    const planung = schreibe("planer", (m) => einst(m, { geoPruefung: true, geoPruefungBestaetigt: true }));
    expect(planung.verweigert ? undefined : planung.mandanten[0].einstellungen.geoPruefung).not.toBe(true);
    const modus = schreibe("leitung", (m) => einst(m, { geoModus: "pflicht" }));
    expect(modus.verweigert).toMatch(/Bestätigung/);
    expect(schreibe("leitung", (m) => einst(m, { geoModus: "irgendwie" })).verweigert).toMatch(/hinweis/);
  });

  it("Kontobeginn: ein ungültiger Tag wird abgewiesen, gültig nur durch die Leitung; die Planung ändert ihn nicht", () => {
    expect(schreibe("leitung", (m) => einst(m, { kontobeginn: "morgen" })).verweigert).toMatch(/Kalendertag/);
    const ok = schreibe("leitung", (m) => einst(m, { kontobeginn: "2026-06-01" }));
    expect(ok.verweigert).toBeFalsy();
    expect(ok.mandanten[0].einstellungen.kontobeginn).toBe("2026-06-01");
    const planung = schreibe("planer", (m) => einst(m, { kontobeginn: "2026-06-01" }));
    expect(planung.verweigert ? undefined : planung.mandanten[0].einstellungen.kontobeginn).toBeUndefined();
  });

  it("Jugendarbeitsschutz: nur wahr/falsch; nur durch die Leitung", () => {
    expect(schreibe("leitung", (m) => einst(m, { jugendschutz: { mehrschichtig: "ja" } })).verweigert).toMatch(/Jugendarbeitsschutz/);
    const ok = schreibe("leitung", (m) => einst(m, { jugendschutz: { mehrschichtig: true } }));
    expect(ok.verweigert).toBeFalsy();
    expect(ok.mandanten[0].einstellungen.jugendschutz.mehrschichtig).toBe(true);
    const planung = schreibe("planer", (m) => einst(m, { jugendschutz: { mehrschichtig: true } }));
    expect(planung.verweigert ? undefined : planung.mandanten[0].einstellungen.jugendschutz).toBeUndefined();
  });

  it("Branchenmodule: unförmige Angabe wird abgewiesen; ein Modul schaltet nur die Leitung (nie die Planung)", async () => {
    const { branchenbestand, schreibeAls, vorlaeufigListe } = await import("./hilfen/branchenbetrieb.mjs");
    const g = branchenbestand({ pakete: ["sicherheit"] });
    const liste = vorlaeufigListe("wachbuch");
    const an = (m) => { m.einstellungen.branchenmodule = { wachbuch: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "Dienstvereinbarung 2026/01" } } }; };
    const lt = schreibeAls(g, "LT", an, { liste });
    expect(lt.verweigert, JSON.stringify(lt.verweigert)).toBeFalsy();
    expect(lt.mandanten[0].einstellungen.branchenmodule.wachbuch.an).toBe(true);
    for (const r of ["PL", "SV", "MA"]) {
      const e = schreibeAls(g, r, an, { liste });
      const stand = e.verweigert ? undefined : e.mandanten[0].einstellungen.branchenmodule;
      expect(stand && stand.wachbuch && stand.wachbuch.an, r).toBeFalsy();
    }
    const kaputt = schreibeAls(g, "LT", (m) => { m.einstellungen.branchenmodule = "an"; }, { liste });
    expect(kaputt.verweigert).toMatch(/Branchenmodule/);
  });

  it("Interne Vorgaben: eine unförmige Liste wird der Leitung abgewiesen; die Planung ändert sie nicht (wirkungslos, kein 403)", () => {
    expect(schreibe("leitung", (m) => { m.vorgaben = "kaputt"; }).verweigert).toMatch(/Vorgaben/);
    const gueltig = { id: "freie-we", name: "Freie Wochenenden", regelart: "zaehlregel", geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1,
      grundlage: { art: "hausregel" }, status: "entwurf",
      parameter: { ereignis: "freies Wochenende", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 2 } };
    const lt = schreibe("leitung", (m) => { m.vorgaben = [gueltig]; });
    expect(lt.verweigert, JSON.stringify(lt.verweigert)).toBeFalsy();
    expect(lt.mandanten[0].vorgaben.map((v) => v.id)).toEqual(["freie-we"]);
    const pl = schreibe("planer", (m) => { m.vorgaben = [gueltig]; });
    expect(pl.verweigert).toBeFalsy();
    expect(pl.mandanten[0].vorgaben ?? []).toEqual([]);
  });
});

/* R76/R85: Der Mitarbeiter-Weg schreibt nur in den Betrieb der Sitzung und nur an die eigene Person. */
describe("MU2: Mitarbeiter-Weg in einem Raum mit zwei Betrieben", () => {
  const zwei = () => ({ version: 9, stand: 1, session: null, mandanten: [betrieb({ id: "m1", name: "Eins" }), betrieb({ id: "m2", name: "Zwei" })] });
  const sitz = { rolle: "mitarbeiter", person: "a1", betrieb: 1, mandantId: "m2" };
  it("die eigene Telefonnummer landet im Betrieb der Sitzung (zweiter Betrieb), nicht im ersten; fremde Personen bleiben", () => {
    const alt = zwei();
    const neu = kopie(alt);
    neu.mandanten = [neu.mandanten[1]];
    neu.mandanten[0].personen = neu.mandanten[0].personen.map((p) => (p.id === "a1" ? { ...p, telefon: "0123" } : p.id === "a2" ? { ...p, telefon: "FREMD" } : p));
    const r = zusammenfuehren(alt, neu, sitz);
    expect(r.verweigert).toBeFalsy();
    expect(r.mandanten[1].personen.find((p) => p.id === "a1").telefon).toBe("0123");
    expect(r.mandanten[1].personen.find((p) => p.id === "a2").telefon, "fremde Person im selben Betrieb").toBeUndefined();
    expect(r.mandanten[0].personen.find((p) => p.id === "a1").telefon, "erster Betrieb unberührt").toBeUndefined();
    expect(r.mandanten[0].name).toBe("Eins");
  });
  it("eine übermittelte Liste, deren erster Betrieb nicht der der Sitzung ist, ändert nichts", () => {
    const alt = zwei();
    const neu = kopie(alt);
    neu.mandanten = [neu.mandanten[0]];
    neu.mandanten[0].personen = neu.mandanten[0].personen.map((p) => (p.id === "a1" ? { ...p, telefon: "0123" } : p));
    const r = zusammenfuehren(alt, neu, sitz);
    expect(JSON.stringify(r.mandanten)).toBe(JSON.stringify(alt.mandanten));
  });
});

/* R75: Schichtmodelle pflegt, wer Schichtfolge UND Personal pflegt (org.edit oder pattern.edit, dazu staff.edit). Heute tragen alle
   Rollen mit vollem Schreibumfang beides; die Prüfung hält auch dann, wenn jemand einer Rolle staff.edit aus der Tabelle nimmt. */
describe("MU2: Schichtmodelle brauchen Schichtfolge- und Personalrecht", () => {
  const modell = [{ id: "M1", name: "Frueh", tage: ["F", "-"] }];
  const ohneRecht = (rolle, recht, f) => {
    const i = MATRIX[rolle].indexOf(recht);
    expect(i, `${rolle} trägt ${recht}`).toBeGreaterThanOrEqual(0);
    MATRIX[rolle].splice(i, 1);
    try { return f(); } finally { MATRIX[rolle].splice(i, 0, recht); }
  };
  it("mit beiden Rechten werden die Modelle gespeichert, ohne staff.edit nicht", () => {
    const lesen = (m) => m.schichtmodelle;
    const mit = schreibe("planer", (m) => { m.schichtmodelle = modell; });
    expect(mit.verweigert, JSON.stringify(mit.verweigert)).toBeFalsy();
    expect(lesen(mit.mandanten[0]).map((x) => x.id)).toEqual(["M1"]);
    const ohne = ohneRecht("planer", "staff.edit", () => schreibe("planer", (m) => { m.schichtmodelle = modell; }));
    expect(ohne.verweigert ? undefined : lesen(ohne.mandanten[0])).toBeUndefined();
  });
  it("ohne Schichtfolge- und Organisationsrecht ebenfalls nicht", () => {
    const r = ohneRecht("planer", "pattern.edit", () => schreibe("planer", (m) => { m.schichtmodelle = modell; }));
    expect(r.verweigert ? undefined : r.mandanten[0].schichtmodelle).toBeUndefined();
  });
});

/* R78, R79, R80, R82, R83: Beschäftigte und Betriebsrat schreiben nur ihre eigene Person und nur die freigegebenen Felder; ein
   Angebot für eine Einsatzlücke markiert der Server nur für Sitzungen mit Planungsrecht; Vertragsfelder und Betreiberstamm
   kommen beim Speichern immer aus dem gespeicherten Stand. */
describe("MU2: eigene Person, Einsatzangebote, Vertragsfelder", () => {
  const stamm = () => bestand(betrieb({ tarif: "basis", status: "aktiv", pakete: ["sicherheit"], seit: "2026-01-01", kontakt: "stamm@example.org", notiz: "Betreibernotiz" }));
  const person_ = (r, id) => r.mandanten[0].personen.find((p) => p.id === id);

  it("Beschäftigte: Kontaktfelder der eigenen Person gelten; Qualifikationen, Rolle, Lohn und die Person eines Kollegen nie", () => {
    const r = schreibe("mitarbeiter", (m) => {
      const a1 = m.personen.find((p) => p.id === "a1");
      a1.telefon = "0123"; a1.qualifikationen = ["Fachkraft"]; a1.lohn = 99; a1.personalnummer = "X1";
      m.personen.find((p) => p.id === "a2").telefon = "FREMD";
    });
    expect(r.verweigert, JSON.stringify(r.verweigert)).toBeFalsy();
    expect(person_(r, "a1").telefon).toBe("0123");
    expect(person_(r, "a1").qualifikationen, "Qualifikation setzt die Leitung, nicht die Person").toBeUndefined();
    expect(person_(r, "a1").lohn).toBeUndefined();
    expect(person_(r, "a1").personalnummer).toBeUndefined();
    expect(person_(r, "a2").telefon).toBeUndefined();
  });

  it("Beschäftigte: die eigene Rolle lässt sich nicht selbst heraufsetzen", () => {
    const r = schreibe("mitarbeiter", (m) => { m.personen.find((p) => p.id === "a1").rolle = "leitung"; });
    const rolle = r.verweigert ? "mitarbeiter" : person_(r, "a1").rolle;
    expect(rolle).toBe("mitarbeiter");
  });

  it("Betriebsrat: nur die Darstellung der eigenen Person; Kontaktfelder der eigenen Person und jede Darstellung einer fremden Person nicht", () => {
    const r = schreibe("betriebsrat", (m) => {
      m.personen.find((p) => p.id === "r1").thema = "dunkel";
      m.personen.find((p) => p.id === "r1").telefon = "0777";
      m.personen.find((p) => p.id === "a1").thema = "FREMD";
    });
    expect(r.verweigert, JSON.stringify(r.verweigert)).toBeFalsy();
    expect(person_(r, "r1").thema).toBe("dunkel");
    expect(person_(r, "r1").telefon).toBeUndefined();
    expect(person_(r, "a1").thema).toBeUndefined();
  });

  it("Einsatzangebot: die Herkunftsmarke setzt der Server nur für Sitzungen mit Planungsrecht, ein mitgeschickter Wert zählt nie", () => {
    const anfrage = { id: "e1", personId: "a1", typ: "einsatz", status: "offen", erstellt: "2026-12-01", antwort: "", von: "2099-05-12", bis: "2099-05-12", dienstId: "F" };
    const marke = (rolle) => {
      const r = schreibe(rolle, (m) => { m.anfragen = [{ ...anfrage, angebotVon: "x9", angebotAm: "2000-01-01" }]; });
      if (!r) return "nicht gespeichert";
      if (r.verweigert) return "verweigert";
      const a = (r.mandanten[0].anfragen || []).find((x) => x.id === "e1");
      return a ? a.angebotVon || "ohne" : "nicht gespeichert";
    };
    expect(marke("leitung")).toBe("l1");
    expect(marke("planer")).toBe("p1");
    expect(marke("subplaner")).toBe("s1");
    for (const rolle of ["mitarbeiter", "betriebsrat"]) expect(["ohne", "nicht gespeichert", "verweigert"], rolle).toContain(marke(rolle));
  });

  it("Vertragsfelder und Betreiberstamm: jede Rolle mit Schreibrecht kann sie weder ändern noch neu setzen noch entfernen", () => {
    for (const rolle of ["leitung", "planer", "subplaner", "mitarbeiter"]) {
      const r = schreibe(rolle, (m) => {
        m.tarif = "enterprise"; m.status = "gesperrt"; m.pakete = ["alle"]; m.seit = "1999-01-01"; m.kontakt = "boese@example.org";
        m.bis = "2099-01-01"; m.selbstAngelegt = true; m.raum = "fremd";
        m.name = rolle === "leitung" || rolle === "planer" ? "Neuer Name" : m.name;
      }, stamm());
      if (r.verweigert) continue;
      const m = r.mandanten[0];
      expect(m.tarif, rolle).toBe("basis");
      expect(m.status, rolle).toBe("aktiv");
      expect(m.pakete, rolle).toEqual(["sicherheit"]);
      expect(m.seit, rolle).toBe("2026-01-01");
      expect(m.kontakt, rolle).toBe("stamm@example.org");
      expect(m.notiz, rolle).toBe("Betreibernotiz");
      expect(m.bis, rolle).toBeUndefined();
      expect(m.selbstAngelegt, rolle).toBeUndefined();
      expect(m.raum, rolle).toBeUndefined();
    }
    const entfernt = schreibe("leitung", (m) => { delete m.tarif; delete m.pakete; delete m.kontakt; }, stamm());
    if (!entfernt.verweigert) {
      expect(entfernt.mandanten[0].tarif).toBe("basis");
      expect(entfernt.mandanten[0].pakete).toEqual(["sicherheit"]);
      expect(entfernt.mandanten[0].kontakt).toBe("stamm@example.org");
    }
  });
});
