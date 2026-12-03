/* P18-13: synthetischer Seed des Entwurfsmodells. Nur erfundene Daten.
   - entwurfBestand(): rein, ohne Ablage (geprüft in pruefungen/entwuerfe-p18-13-seed.test.js, genutzt von
     pruefungen/entwuerfe-p18-13-f1-speicherwarteschlange.test.js) — der Betrieb des Ablaufs, für das
     Entwurfsmodell markiert (einstellungen.entwurfsmodell.aktiv, wie nach der Aktivierung A-4), mit veröffentlichter Version 1 des
     Abnahmemonats (e2e/zeitbasis.mjs, 2026-11). Zwei Beschäftigte im Frühdienst an zwei Tagen nach dem Abnahmetag; Planung, Leitung
     und Schichtverantwortung als Personen mit eigenem Zugang, dazu der Betriebsrat (W25). Kein Entwurf: den legt die Planung im Test
     an. Dazu ein zweiter, ebenfalls markierter Betrieb (Index 1, eigene Personen und Planung), der getrennt bleibt.
   - W28 (2026-12-03): Der Kindprozess, der diesen Bestand in die isolierte Browser-Testumgebung schrieb, ist mit der Testumgebung
     zurückgenommen (Wächter W-1 erlaubt nur den Lade-Haken der Branchenmodule). e2e/entwurfsmodell-ablauf.spec.mjs ist bis zur
     Betreiberentscheidung übersprungen; Stand in docs/acc45/P18-SCHNITT.md (P18-13). */

/** Abnahmemonat (e2e/zeitbasis.mjs ABNAHME_ZEITPUNKT 2026-11-14). */
export const ENTWURF_YM = "2026-11";
/** Tag des ersten Entwurfs (vor der Freigabe) und Tag der Änderung nach der Freigabe; beide nach dem Abnahmetag. */
export const TAG_ENTWURF = "2026-11-20";
export const TAG_DANACH = "2026-11-21";
const AM = "2026-11-01T08:00:00.000Z";

/** Zugänge je Raum: Schlüssel → [Person, Rolle]. */
export const ENTWURF_ZUGAENGE = Object.freeze({ leitung: ["l1", "leitung"], planer: ["pl1", "planer"], subplaner: ["s1", "subplaner"],
  mitarbeiter: ["a1", "mitarbeiter"], betriebsrat: ["br1", "betriebsrat"] });
/** Zweiter Betrieb im selben Raum (Index 1, W25): bleibt vom Entwurf des ersten getrennt. Zugang der Planung dort. */
export const ZWEITER_BETRIEB = "m-entwurf-2";
export const ZWEITER_ZUGAENGE = Object.freeze({ planerZwei: ["pl2", "planer"] });
/** Die Beschäftigte, deren Plan sich ändert, und eine zweite ohne Änderung. Erfundene Namen. */
export const BESCHAEFTIGTE = Object.freeze([{ id: "a1", vorname: "Testkraft", nachname: "Ahorn" }, { id: "a2", vorname: "Testkraft", nachname: "Birke" }]);

/**
 * Der Betrieb eines Raums: Vorlage leerer Betriebe (Branche Pflege, Schichtfolge ganz frei), dazu die Personen, die Frühdienste,
 * die Marke des Entwurfsmodells und die veröffentlichte Version 1 des Monats.
 * @param {{ baueLeerenBetrieb: (o: any) => any, planInhaltHash: Function, aufgeloesterMonat: Function, dienstzeitenFuerVersion: Function }} k
 */
export function entwurfBetrieb(k) {
  const g = k.baueLeerenBetrieb({ name: "Testhaus Ahornweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" });
  const m = g.mandanten[0];
  m.id = "m-entwurf";
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...BESCHAEFTIGTE.map((p) => ({ ...p, rolle: "mitarbeiter", eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...Object.values(ENTWURF_ZUGAENGE).filter(([pid]) => !BESCHAEFTIGTE.some((b) => b.id === pid)).map(([pid, rolle]) => ({ id: pid,
      vorname: "Stab", nachname: `Ahornstab-${pid}`, rolle, status: "aktiv", wochenstunden: 40, eintritt: "2020-01-01",
      bereich: rolle === "subplaner" ? e1 : "ALLE", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], qualifikationen: [] })),
  ];
  /* Keine erledigte Tour vorbelegt (W25): Das Schließen der Tour schreibt einen PUT, der sich mit dem ersten Serverweg des Tests
     kreuzt — genau der Fall von Befund P18-13 F-1 (docs/acc45/P18-SCHNITT.md); der Entwurfsweg schließt die eigene
     Speicherwarteschlange vorher ab (src/lib/entwurfsweg.js). */
  m.abweichungen = Object.fromEntries(BESCHAEFTIGTE.flatMap((p) => [TAG_ENTWURF, TAG_DANACH].map((t) => [`${p.id}|${t}`, "F"])));
  m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00.000Z", von: "l1" } };
  const inhalt = k.planInhaltHash(k.aufgeloesterMonat(m, ENTWURF_YM));
  m.veroeffentlichung = { [ENTWURF_YM]: { version: 1, inhalt, am: AM, von: "pl1", rolle: "planer", art: "veroeffentlichung",
    dienstzeiten: k.dienstzeitenFuerVersion(m, null), verlauf: [{ version: 1, art: "veroeffentlichung", am: AM, von: "pl1", inhalt, geaendert: 0 }] } };
  m.freigaben = { [ENTWURF_YM]: { stand: 1, zeit: AM, durch: null } };
  m.entwuerfe = {};
  m.entwurfAbweichungen = {};
  return { g, m };
}

/**
 * Der zweite Betrieb (W25): ebenfalls markiert, eigene veröffentlichte Version 1, eigene Personen (andere Kennungen), kein Entwurf.
 * @param {{ baueLeerenBetrieb: (o: any) => any, planInhaltHash: Function, aufgeloesterMonat: Function, dienstzeitenFuerVersion: Function }} k
 */
export function zweiterBetrieb(k) {
  const m = k.baueLeerenBetrieb({ name: "Testhaus Birkenweg", branche: "pflege", email: "e2e@example.invalid", land: "HE", raum: "e2e" }).mandanten[0];
  m.id = ZWEITER_BETRIEB;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  const stamm = { status: "aktiv", wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], qualifikationen: [] };
  m.personen = [{ id: "b1", vorname: "Testkraft", nachname: "Buche", rolle: "mitarbeiter", ...stamm },
    { id: "pl2", vorname: "Stab", nachname: "Birkenstab-pl2", rolle: "planer", bereich: "ALLE", ...stamm }];
  m.abweichungen = { [`b1|${TAG_ENTWURF}`]: "F" };
  m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00.000Z", von: "pl2" } };
  const inhalt = k.planInhaltHash(k.aufgeloesterMonat(m, ENTWURF_YM));
  m.veroeffentlichung = { [ENTWURF_YM]: { version: 1, inhalt, am: AM, von: "pl2", rolle: "planer", art: "veroeffentlichung",
    dienstzeiten: k.dienstzeitenFuerVersion(m, null), verlauf: [{ version: 1, art: "veroeffentlichung", am: AM, von: "pl2", inhalt, geaendert: 0 }] } };
  m.freigaben = { [ENTWURF_YM]: { stand: 1, zeit: AM, durch: null } };
  m.entwuerfe = {};
  m.entwurfAbweichungen = {};
  return m;
}

/** Der ganze Raum: der Betrieb des Ablaufs (Index 0) und der zweite Betrieb (Index 1). */
export function entwurfBestand(k) {
  const { g, m } = entwurfBetrieb(k);
  g.mandanten = [m, zweiterBetrieb(k)];
  g.version = 9;
  return g;
}
