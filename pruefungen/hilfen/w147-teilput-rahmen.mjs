/* ==========================================================================
   W147: Vergleichsrahmen alt gegen neu für den Teil-PUT (Variante C, AP 1)
   Grundlage: docs/acc45/VARIANTE-C-ENTWURF.md, Abschnitt 3.

   Dieses Modul enthält den Ausgangsbestand und die Folgen (Szenarien). Die Läufer, die Vergleiche und die
   Mocks stehen in pruefungen/w147-variante-c-rahmen.test.js.

   Spätere Arbeitspakete (AP 2–7) ändern hier nichts. Sie ändern nur die Läuferangabe NEU in der Testdatei,
   ab AP 7 also den Schalter. Jede Folge läuft mit fester Uhr (FEST.uhr), fester Zufallsfolge, eigener Ablage
   und demselben Raumnamen. Deshalb sind Antworten und Dateien zweier Läufe byte-gleich, und verglichen wird
   ohne Maske.

   Folgen, wie im Entwurf: Zellwechsel, Monats- und Jahresgrenze, Strukturänderung, Stempel und Korrektur,
   Monatsabschluss, Löschrolle samt Löschlauf, veralteter Stand, zwei Betriebe, Altfehler im Bestand.
   Alle Daten sind synthetisch.
   ========================================================================== */

/** Feste Uhr aller Läufe: Donnerstag, 03.12.2026, 10:15 Uhr in Berlin. */
export const FEST = Object.freeze({ uhr: Date.parse("2026-12-03T09:15:00.000Z"), heute: "2026-12-03" });
export const RAUM = "w147-rahmen";

export const ROLLEN = Object.freeze({
  LT: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  PL: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  A1: { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" },
  L2: { rolle: "leitung", person: "l2", betrieb: 1, mandantId: "m2" },
});

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org` });

/** Monate von 2024-09 bis 2027-02 (30 Monate). */
export function monate() {
  const aus = [];
  for (let j = 2024, m = 9; j < 2027 || (j === 2027 && m <= 2); m === 12 ? (j += 1, m = 1) : (m += 1))
    aus.push(`${j}-${String(m).padStart(2, "0")}`);
  return aus;
}

function betrieb(id, name, arbeit, leitung, mitPlaner, { standortAlt = true } = {}) {
  const plan = {}, ist = {}, stempel = {};
  monate().forEach((mo, i) => {
    for (const pid of arbeit) {
      for (const t of ["03", "10", "17"]) plan[`${pid}|${mo}-${t}`] = (i + Number(t)) % 2 ? "F" : "N";
      for (const t of ["03", "10"]) {
        const tag = `${mo}-${t}`;
        if (tag >= FEST.heute) continue;
        ist[`${pid}|${tag}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" };
        stempel[`${pid}|${tag}`] = { start: "05:58", ende: "14:05", quelle: "app" };
      }
    }
  });
  /* Weit voraus (79 Tage): Nacht, danach Spät mit genau 11 Stunden Ruhe. Eine längere Nacht verletzt die Ruhezeit erst
     dort; das prüft der Horizont der Strukturänderung (schutzdurchsetzung.mjs SCHUTZ_HORIZONT_TAGE). */
  plan[`${arbeit[1]}|2027-02-20`] = "N";
  plan[`${arbeit[1]}|2027-02-21`] = "S";
  /* Gestern und vorgestern gestempelt, für die Korrektur. */
  for (const pid of arbeit) for (const tag of ["2026-11-30", "2026-12-02"]) {
    ist[`${pid}|${tag}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" };
    stempel[`${pid}|${tag}`] = { start: "05:58", ende: "14:05", quelle: "app" };
  }
  /* Standort-Ergebnisse vor und nach dem Standort-Stichtag (Frist der Gründe, Vorgabe 3 Monate). */
  for (const tag of [...(standortAlt ? ["2026-07-10"] : []), "2026-11-10"]) {
    const k = `${arbeit[0]}|${tag}`;
    stempel[k] = { ...stempel[k], ortStart: "Haus", geprueftStart: true, innerhalbStart: true };
  }
  const personen = [...arbeit.map((p, i) => person(p, "mitarbeiter", i % 2 ? "e2" : "e1")),
    ...(mitPlaner ? [person("p1", "planer", "ALLE")] : []), person(leitung, "leitung", "ALLE")];
  return {
    id, name, branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
      { id: "S", name: "Spät", start: "17:00", ende: "23:00", pause: 30 }],
    zyklus: ["F", "F", "N", "N", "-", "-"], anker: "2026-01-05", zyklusLaenge: 6, gruppen: [], versatzTageVon: {},
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [],
    qualifikationen: [], genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1, personen,
    abweichungen: plan, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [], nachrichten: [], notrufe: [],
    erfassung: ist, einstempeln: stempel, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: `${id}@example.org`,
  };
}

/** Ausgangsbestand: zwei Betriebe in einem Raum, 30 Monate. `altfehler` legt Fehler in alte Monate (vorbei an den Prüfungen). */
export function bestandW147({ altfehler = false, standortAlt = true } = {}) {
  const m1 = betrieb("m1", "Haus A", ["m0", "a1", "b1"], "l1", true, { standortAlt });
  const m2 = betrieb("m2", "Haus B", ["c1", "d1"], "l2", false);
  if (altfehler) {
    m1.erfassung["a1|2025-03-03"] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "", pause: 999 };
    m1.abweichungen["b1|2025-02-04"] = "X";        // unbekannte Dienstart
    m1.abweichungen["m0|2025-04-09"] = "N";        // Nacht vor Früh: Ruhezeit verletzt
    m1.abweichungen["m0|2025-04-10"] = "F";
  }
  return { version: 9, stand: 1, mandanten: [m1, m2] };
}

/* ---------------------------------------------------------------------------
   Folgen. Jede bekommt `api` (siehe Testdatei) und ruft nur Endpunkte auf. Jede Antwort wird aufgezeichnet,
   auch die Absagen. `api.lesen(rolle)` gibt den gelesenen Bestand zurück, `api.delta(...)` baut den Rumpf des Teil-PUTs
   wie die Oberfläche (Basis-Versionen aus dem Gelesenen).
   --------------------------------------------------------------------------- */

const z = (feld, k, neu) => ({ feld, k, neu });

export const SZENARIEN = Object.freeze([
  { name: "zellwechsel", async schritte(api) {
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("abweichungen", "a1|2026-12-15", "F"), z("abweichungen", "b1|2026-12-17", null)]));
    const g2 = await api.lesen("PL");
    await api.teile("PL", api.delta(g2, "PL", [z("abweichungen", "m0|2026-12-24", "-")]));
  } },
  { name: "monatsgrenze", async schritte(api) {
    const g = await api.lesen("LT");
    /* Nacht am 30.11., Früh am 01.12.: Ruhezeit über die Monatsgrenze. */
    await api.teile("LT", api.delta(g, "LT", [z("abweichungen", "a1|2026-11-30", "N"), z("abweichungen", "a1|2026-12-01", "F")]));
    const g2 = await api.lesen("LT");
    await api.teile("LT", api.delta(g2, "LT", [z("abweichungen", "a1|2026-11-30", "N")]));
    const g3 = await api.lesen("LT");
    await api.teile("LT", api.delta(g3, "LT", [z("abweichungen", "a1|2026-12-01", "F")]));
  } },
  { name: "jahresgrenze", async schritte(api) {
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("abweichungen", "m0|2026-12-31", "N")]));
    const g2 = await api.lesen("LT");
    await api.teile("LT", api.delta(g2, "LT", [z("abweichungen", "m0|2027-01-01", "F")]));
    const g3 = await api.lesen("LT");
    await api.teile("LT", api.delta(g3, "LT", [z("abweichungen", "m0|2027-01-02", "-"), z("abweichungen", "b1|2027-01-03", "F")]));
  } },
  { name: "strukturaenderung", async schritte(api) {
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) }));
    const g2 = await api.lesen("LT");
    /* Längere Nacht: verletzt die Ruhezeit erst am 21.02.2027 (im Horizont von 120 Tagen). */
    await api.teile("LT", api.delta(g2, "LT", [], { dienstarten: (w) => w.map((d) => (d.id === "N" ? { ...d, start: "21:00", ende: "07:30" } : d)) }));
    const g2b = await api.lesen("LT");
    await api.teile("LT", api.delta(g2b, "LT", [], { dienstarten: (w) => w.map((d) => (d.id === "N" ? { ...d, start: "21:30" } : d)) }));
    const g3 = await api.lesen("LT");
    await api.teile("LT", api.delta(g3, "LT", [z("abweichungen", "a1|2026-12-18", "N")],
      { zyklus: () => ["F", "N", "-", "F", "N", "-"] }));
  } },
  { name: "stempel-korrektur", async schritte(api) {
    await api.stempeln("A1", "start");
    await api.korrektur("LT", { personId: "a1", datum: "2026-12-02", start: "05:58", ende: "14:30", grund: "Ausstempeln zu früh" });
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("erfassung", "b1|2026-12-01", { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" })]));
    const g2 = await api.lesen("PL");
    /* Stempel-Integrität: ein Stempel lässt sich über den Teilweg nicht ändern. */
    await api.teile("PL", api.delta(g2, "PL", [z("einstempeln", "b1|2026-11-30", { start: "04:00", ende: "14:05", quelle: "app" })]));
    await api.stempeln("A1", "ende");
  } },
  { name: "monatsabschluss", async schritte(api) {
    await api.abschluss("LT", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true });
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("erfassung", "a1|2026-10-10", { start: "06:00", ende: "13:00", bestaetigt: true, grund: "" })]));
    const g2 = await api.lesen("LT");
    await api.teile("LT", api.delta(g2, "LT", [z("abweichungen", "a1|2026-10-17", "-")]));
    const g3 = await api.lesen("LT");
    await api.teile("LT", api.delta(g3, "LT", [z("abweichungen", "a1|2026-12-10", "-")]));
  } },
  { name: "loeschrolle", async schritte(api) {
    const g = await api.lesen("LT");
    /* Ist-Zeit eines gestempelten Tages: abgelaufen (älter als 24 Monate) gegen noch aufzubewahren. */
    await api.teile("LT", api.delta(g, "LT", [z("erfassung", "a1|2024-10-03", null)]));
    const g2 = await api.lesen("LT");
    await api.teile("LT", api.delta(g2, "LT", [z("erfassung", "a1|2026-10-03", null)]));
    const g3 = await api.lesen("PL");
    await api.teile("PL", api.delta(g3, "PL", [z("einstempeln", "b1|2024-09-10", null)]));   // kein Feld des Teilwegs
    /* Gespeicherte Standort-Ergebnisse jenseits der Gründe-Frist (2026-07-10): so hält ALT den Löschlauf an. */
    const v = await api.loeschlauf("LT", { vorschau: true });
    await api.loeschlauf("LT", { bestaetigt: v && v.kennung });
  } },
  { name: "loeschlauf", standortAlt: false, async schritte(api) {
    const v = await api.loeschlauf("LT", { vorschau: true });
    await api.loeschlauf("LT", { bestaetigt: v && v.kennung });
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("abweichungen", "a1|2026-12-15", "F")]));
  } },
  { name: "veralteter-stand", async schritte(api) {
    const gL = await api.lesen("LT");
    const gP = await api.lesen("PL");
    await api.teile("LT", api.delta(gL, "LT", [z("abweichungen", "a1|2026-12-20", "F")]));
    await api.teile("PL", api.delta(gP, "PL", [z("abweichungen", "b1|2026-12-21", "F")]));       // andere Zelle
    await api.teile("PL", api.delta(gP, "PL", [z("abweichungen", "a1|2026-12-20", "-")]));       // dieselbe Zelle
    await api.voll("LT", api.vollRumpf(gL, (m) => { m.abweichungen["m0|2026-12-22"] = "F"; })); // veralteter Voll-PUT
    const g2 = await api.lesen("LT");
    await api.voll("LT", api.vollRumpf(g2, (m) => { m.abweichungen["m0|2026-12-23"] = "N"; }));
  } },
  { name: "zwei-betriebe", async schritte(api) {
    const g2 = await api.lesen("L2");
    await api.teile("L2", api.delta(g2, "L2", [z("abweichungen", "c1|2026-12-15", "F")]));
    const g1 = await api.lesen("LT");
    await api.teile("LT", api.delta(g1, "LT", [z("abweichungen", "a1|2026-12-15", "N")]));
    const g3 = await api.lesen("L2");
    await api.teile("L2", api.delta(g3, "L2", [z("abweichungen", "a1|2026-12-16", "F")]));        // Person des anderen Betriebs
  } },
  { name: "altfehler", altfehler: true, async schritte(api) {
    const g = await api.lesen("LT");
    await api.teile("LT", api.delta(g, "LT", [z("abweichungen", "a1|2026-12-15", "F")]));
    const g2 = await api.lesen("LT");
    await api.teile("LT", api.delta(g2, "LT", [z("abweichungen", "b1|2025-02-04", "F")]));        // Altfehler behoben
    const g3 = await api.lesen("LT");
    await api.voll("LT", api.vollRumpf(g3, (m) => { m.abweichungen["m0|2026-12-26"] = "F"; }));
  } },
]);
