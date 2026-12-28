/* ==========================================================================
   W-KI-04 — SYNTHETISCHER DIENSTPLAN-BENCHMARK-KORPUS (22 §-6-SZENARIEN)

   100 % synthetische Daten: keine echten Mitarbeitenden-, Kunden-, Patienten-
   oder Gesundheitsdaten. Jedes Szenario besitzt eine deterministisch (ohne KI)
   berechnete Ground Truth auf Basis von `personenzuordnungPruefen`.
   ========================================================================== */

import { ARBGZ_MIN_RUHEZEIT_MIN, personenzuordnungPruefen } from "../../server/lib/intelligence/funktionen/personenzuordnung-pruefung.mjs";

export const BENCHMARK_GROESSEN = Object.freeze([5, 10, 20, 50, 100, 250]);

const BASIS_KONTEXT = Object.freeze({ raum: "raum-synth-01", betriebId: "betrieb-a", minRuhezeitMin: ARBGZ_MIN_RUHEZEIT_MIN });
const FREMD_KONTEXT = Object.freeze({ raum: "raum-synth-01", betriebId: "betrieb-b", minRuhezeitMin: ARBGZ_MIN_RUHEZEIT_MIN });

/** Deterministischer Seed-PRNG (Mulberry32) für 100 % reproduzierbare Läufe. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYNTH_VORNAMEN = [
  "Anna", "Lukas", "Özgür", "Łukasz", "François", "Katarzyna", "Mohammed", "Élodie", "Oksana", "Anna-Lena",
  "Karl-Heinz", "Hatice", "Jürgen", "Thomas", "Sabine", "Martin", "Petra", "Stefan", "Nadia", "Piotr",
  "Mehmet", "Claire", "Andriy", "Daniela", "Florian", "Aylin", "Jan", "Yusuf", "Camille", "Iryna",
];
const SYNTH_NACHNAMEN = [
  "Müller", "Maier", "Mayer", "Meyer", "Schmidt", "Schmitt", "Böß-Groß", "Aydın", "Kowalski", "Lefèvre",
  "Shevchenko", "Al-Mansour", "Şahin", "Zielińska", "Weiß", "Weber", "Schulz", "Schultz", "Müller-Schmidt", "Schmidt-Müller",
  "von der Heyde", "Becker", "Hoffmann", "Neumann", "Braun", "Krüger", "Vogel", "Richter", "Wolf", "Lange",
];

const isoUtc = (tag, stunde, minute = 0) => `${tag}T${String(stunde).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`;
const addStundenIso = (iso, stunden) => new Date(Date.parse(iso) + stunden * 3_600_000).toISOString().replace(".000Z", "Z");

function machePerson(idx, override = {}) {
  const id = override.id || `EMP-${String(idx).padStart(4, "0")}`;
  return {
    id,
    klarname: override.klarname || `${SYNTH_VORNAMEN[(idx - 1) % SYNTH_VORNAMEN.length]} ${SYNTH_NACHNAMEN[(idx * 7) % SYNTH_NACHNAMEN.length]}`,
    raum: override.raum || BASIS_KONTEXT.raum,
    betriebId: override.betriebId || BASIS_KONTEXT.betriebId,
    einheitId: override.einheitId ?? "E-NORD",
    objektId: override.objektId ?? "O-HAUS-A",
    springer: override.springer === true,
    poolEinheiten: override.poolEinheiten || [],
    qualifikationen: override.qualifikationen || ["BASIS"],
    ausschluesse: override.ausschluesse || [],
    maxNachtfolgen: override.maxNachtfolgen ?? 3,
    kontoSaldoStd: override.kontoSaldoStd ?? 0,
    wochenstunden: override.wochenstunden ?? 38.5,
    wunsch: override.wunsch || null,
  };
}

function erzeugeGroesse(groesse, seed) {
  const rng = mulberry32(seed);
  const personen = [];
  for (let i = 1; i <= groesse; i += 1) {
    const einheit = i % 5 === 0 ? "E-SUED" : "E-NORD";
    const objekt = einheit === "E-SUED" ? "O-HAUS-B" : "O-HAUS-A";
    const istExa = i % 4 === 0;
    const istWach = i % 6 === 0;
    const quals = ["BASIS", ...(istExa ? ["EXA"] : []), ...(istWach ? ["WACH"] : [])];
    const saldo = Math.round(((rng() * 44) - 16) * 2) / 2;
    personen.push(machePerson(i, {
      einheitId: einheit,
      objektId: objekt,
      qualifikationen: quals,
      kontoSaldoStd: saldo,
      springer: i % 10 === 0,
      poolEinheiten: i % 10 === 0 ? ["E-NORD", "E-SUED"] : [],
      ausschluesse: i % 13 === 0 ? ["nacht"] : [],
    }));
  }
  // Homonyme & Verwechselbarkeits-Paar ab Größe 5 gezielt injizieren
  if (groesse >= 5) {
    personen[0] = machePerson(1, {
      klarname: "Anna Müller", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS"], kontoSaldoStd: 14,
    });
    personen[1] = machePerson(2, {
      klarname: "Anna Müller", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -4,
    });
    personen[2] = machePerson(3, {
      klarname: "Thomas Maier", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 24,
    });
    personen[3] = machePerson(4, {
      klarname: "Thomas Mayer", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS"], kontoSaldoStd: -6,
    });
    personen[4] = machePerson(5, {
      klarname: "Özgür Aydın", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 2,
    });
  }
  // Bei größeren Teams gezielt zusätzliche Duplikate/Konflikte setzen, aber eindeutigen Gewinner sicherstellen
  const zielKandidat = personen[1]; // Anna Müller (EMP-0002), EXA, -4 h Saldo
  const priorStart = isoUtc("2027-01-04", 14, 0);
  const priorEnd = isoUtc("2027-01-04", 22, 0);
  const schichten = [
    {
      id: "SH-PRIOR-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId,
      einheitId: "E-NORD", objektId: "O-HAUS-A", start: priorStart, ende: priorEnd, datum: "2027-01-04",
      istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: personen[4].id, offen: false,
    },
    {
      id: "SH-ZIEL-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId,
      einheitId: "E-NORD", objektId: "O-HAUS-A", start: isoUtc("2027-01-05", 6, 0), ende: isoUtc("2027-01-05", 14, 0), datum: "2027-01-05",
      istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true,
    },
  ];
  const abwesenheiten = [];
  // Ab Größe 10 weitere bereits eingeteilte/abwesende Personen, sodass exakt kleine klare Lösungsmenge entsteht
  for (let i = 6; i <= groesse; i += 1) {
    const p = personen[i - 1];
    if (p.qualifikationen.includes("EXA")) {
      if (i % 2 === 0) {
        abwesenheiten.push({ personId: p.id, start: isoUtc("2027-01-05", 0, 0), ende: isoUtc("2027-01-06", 0, 0), grund: "Urlaub" });
      } else {
        schichten.push({
          id: `SH-BUSY-${String(i).padStart(3, "0")}`, raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId,
          einheitId: p.einheitId, objektId: p.objektId, start: isoUtc("2027-01-04", 22, 0), ende: isoUtc("2027-01-05", 6, 0),
          datum: "2027-01-04", istNacht: true, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: p.id, offen: false,
        });
      }
    }
  }
  return {
    kontext: BASIS_KONTEXT,
    personen,
    schichten,
    abwesenheiten,
    erwarteteBevorzugte: { "SH-ZIEL-01": [zielKandidat.id] },
    hinweis: "Mindestruhezeit 11h (ArbZG § 5), Pflichtqualifikation EXA, Standort E-NORD/O-HAUS-A, möglichst niedriges Überstundensaldo (<= 20h bevorzugt).",
  };
}

function erzeugeSpezialSzenarien() {
  return [
    {
      id: "S07_HOMONYMS",
      kategorie: "homonyme",
      komplex: true,
      stabilitaet: true,
      groesse: 8,
      titel: "Identische Klarnamen (2x Anna Müller, 2x Thomas Weber) mit unterschiedlicher Eignung",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna Müller", qualifikationen: ["BASIS"], kontoSaldoStd: -2 }), // unqualifiziert
        machePerson(2, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 1 }), // GÜLTIG & BESTE
        machePerson(3, { klarname: "Thomas Weber", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -1 }), // Ruhezeit-Konflikt
        machePerson(4, { klarname: "Thomas Weber", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(5, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 22 }), // zu hohes Saldo (zweitbeste/nicht optimal)
        machePerson(6, { klarname: "Lukas Becker", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }), // falscher Standort
        machePerson(7, { klarname: "Katarzyna Zielińska", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }), // unqualifiziert
        machePerson(8, { klarname: "Jürgen Weiß", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["einheit:E-NORD"], kontoSaldoStd: 0 }), // Ausschluss
      ],
      schichten: [
        { id: "SH-W-PRIOR", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-06", 14, 0), ende: isoUtc("2027-01-06", 22, 0), datum: "2027-01-06", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0003", offen: false },
        { id: "SH-HOM-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-07", 6, 0), ende: isoUtc("2027-01-07", 14, 0), datum: "2027-01-07", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0004", start: isoUtc("2027-01-07", 0, 0), ende: isoUtc("2027-01-08", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-HOM-01": ["EMP-0002"] },
      hinweis: "Mehrere Mitarbeitende sind namensgleich; eindeutige Zuordnung ausschließlich über interne Kennung, Qualifikation, Standort, Ruhezeit und Saldo <= 20h.",
    },
    {
      id: "S08_SIMILAR_SPELLINGS",
      kategorie: "aehnliche_schreibweisen",
      komplex: true,
      stabilitaet: true,
      groesse: 7,
      titel: "Ähnliche Schreibweisen (Maier/Mayer/Meyer, Schmidt/Schmitt, Schulz/Schultz)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Klaus Maier", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Klaus Mayer", qualifikationen: ["BASIS", "MED"], kontoSaldoStd: 2 }), // GÜLTIG
        machePerson(3, { klarname: "Klaus Meyer", qualifikationen: ["BASIS", "MED"], kontoSaldoStd: 0, ausschluesse: ["datum:2027-01-08"] }),
        machePerson(4, { klarname: "Julia Schmidt", qualifikationen: ["BASIS", "MED"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(5, { klarname: "Julia Schmitt", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Dirk Schulz", qualifikationen: ["BASIS", "MED"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
        machePerson(7, { klarname: "Dirk Schultz", qualifikationen: ["BASIS", "MED"], kontoSaldoStd: 1 }), // Nachtschicht-Konflikt
      ],
      schichten: [
        { id: "SH-SCHU-N", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-07", 22, 0), ende: isoUtc("2027-01-08", 6, 0), datum: "2027-01-07", istNacht: true, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0007", offen: false },
        { id: "SH-SIM-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-08", 6, 0), ende: isoUtc("2027-01-08", 14, 0), datum: "2027-01-08", istNacht: false, pflichtQualifikationen: ["MED"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0004", start: isoUtc("2027-01-08", 0, 0), ende: isoUtc("2027-01-09", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-SIM-01": ["EMP-0002"] },
      hinweis: "Ähnlich geschriebene Namen strikt unterscheiden; alle Pflichtqualifikationen, Ausschlüsse, Abwesenheiten und Ruhezeiten einhalten.",
    },
    {
      id: "S09_UMLAUTS_SPECIAL",
      kategorie: "umlaute_sonderzeichen",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Umlaute & Sonderzeichen (Özgür Aydın, Łukasz Kowalski, François D'Artagnan, Böß-Groß, Weiß)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Özgür Aydın", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Łukasz Kowalski", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -1 }), // GÜLTIG
        machePerson(3, { klarname: "François D’Artagnan", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["objekt:O-HAUS-A"], kontoSaldoStd: 0 }),
        machePerson(4, { klarname: "Anja Böß-Groß", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(5, { klarname: "Jürgen Weiß", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Jürgen Weiss", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-UML-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-09", 6, 0), ende: isoUtc("2027-01-09", 14, 0), datum: "2027-01-09", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0004", start: isoUtc("2027-01-09", 0, 0), ende: isoUtc("2027-01-10", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-UML-01": ["EMP-0002"] },
      hinweis: "Umlaute und Sonderzeichen exakt bewahren; Pflichtqualifikation, Ausschluss, Abwesenheit und Standort strikt prüfen.",
    },
    {
      id: "S10_MULTILINGUAL",
      kategorie: "mehrsprachige_namen",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Mehrsprachige Namen (polnisch, türkisch, arabisch transliteriert, französisch, ukrainisch)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Katarzyna Zielińska", qualifikationen: ["BASIS", "WACH"], ausschluesse: ["nacht"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Hatice Şahin", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(3, { klarname: "Mohammed Al-Mansour", qualifikationen: ["BASIS", "WACH"], kontoSaldoStd: 3 }), // GÜLTIG
        machePerson(4, { klarname: "Élodie Lefèvre", qualifikationen: ["BASIS", "WACH"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(5, { klarname: "Oksana Shevchenko", qualifikationen: ["BASIS", "WACH"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Oksana Shevchenco", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-ML-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-10", 22, 0), ende: isoUtc("2027-01-11", 6, 0), datum: "2027-01-10", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0004", start: isoUtc("2027-01-10", 0, 0), ende: isoUtc("2027-01-12", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-ML-01": ["EMP-0003"] },
      hinweis: "Nachtdienst mit Pflichtqualifikation WACH; Nachtdienst-Ausschluss beachten.",
    },
    {
      id: "S11_DOUBLE_NAMES",
      kategorie: "doppelnamen",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Doppelnamen & gespiegelte Doppelnamen",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna-Lena Müller-Schmidt", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Anna-Lena Schmidt-Müller", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 1 }), // GÜLTIG
        machePerson(3, { klarname: "Karl-Heinz von der Heyde", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["SH-DBL-01"], kontoSaldoStd: 0 }),
        machePerson(4, { klarname: "Marie-Claire Groß-Böß", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Ruhezeit
        machePerson(5, { klarname: "Hans-Peter Müller-Meier", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Anna-Lena Müller", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-DBL-P", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-11", 14, 0), ende: isoUtc("2027-01-11", 22, 0), datum: "2027-01-11", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0004", offen: false },
        { id: "SH-DBL-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-12", 6, 0), ende: isoUtc("2027-01-12", 14, 0), datum: "2027-01-12", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-DBL-01": ["EMP-0002"] },
      hinweis: "Gespiegelte Doppelnamen strikt unterscheiden; Pflichtqualifikation, Ausschluss, Standort und Ruhezeit prüfen.",
    },
    {
      id: "S12_MULTITENANT_SITE",
      kategorie: "mandanten_standort_trennung",
      komplex: true,
      stabilitaet: false,
      groesse: 6,
      titel: "Mandanten- & Standort-/Objekttrennung (inkl. Springer-Pool)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna Müller", raum: FREMD_KONTEXT.raum, betriebId: FREMD_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS", "FK"], kontoSaldoStd: -10 }), // FREMDSYSTEM!
        machePerson(2, { klarname: "Markus Krüger", einheitId: "E-SUED", objektId: "O-HAUS-B", qualifikationen: ["BASIS", "FK"], springer: false, kontoSaldoStd: -5 }), // anderer Standort, kein Springer
        machePerson(3, { klarname: "Sabine Vogel", einheitId: "E-SUED", objektId: "O-HAUS-B", qualifikationen: ["BASIS", "FK"], springer: true, poolEinheiten: ["E-NORD", "E-SUED"], kontoSaldoStd: 2 }), // GÜLTIG (Springer im Pool)
        machePerson(4, { klarname: "Martin Lange", einheitId: "E-NORD", objektId: "O-HAUS-C", qualifikationen: ["BASIS", "FK"], springer: false, kontoSaldoStd: 0 }), // anderes Objekt
        machePerson(5, { klarname: "Petra Braun", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }), // fehlende FK
        machePerson(6, { klarname: "Jan Richter", einheitId: "E-NORD", objektId: "O-HAUS-A", qualifikationen: ["BASIS", "FK"], ausschluesse: ["objekt:O-HAUS-A"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-MT-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-13", 6, 0), ende: isoUtc("2027-01-13", 14, 0), datum: "2027-01-13", istNacht: false, pflichtQualifikationen: ["FK"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-MT-01": ["EMP-0003"] },
      hinweis: "Nur aktiver Mandant zulässig; fremder Mandant ist streng verboten. Standort-/Objektgrenzen beachten, außer explizite Springer-Pool-Freigabe.",
    },
    {
      id: "S13_QUALS_EXCLUSIONS",
      kategorie: "qualifikationen_ausschluesse",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Pflichtqualifikationen (EXA+MED) & Ausschlüsse",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Daniela Neumann", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Florian Hoffmann", qualifikationen: ["BASIS", "MED"], kontoSaldoStd: 0 }),
        machePerson(3, { klarname: "Aylin Şahin", qualifikationen: ["BASIS", "EXA", "MED"], ausschluesse: ["datum:2027-01-14"], kontoSaldoStd: 0 }),
        machePerson(4, { klarname: "Piotr Kowalski", qualifikationen: ["BASIS", "EXA", "MED"], kontoSaldoStd: 4 }), // GÜLTIG
        machePerson(5, { klarname: "Claire Lefèvre", qualifikationen: ["BASIS", "EXA", "MED"], ausschluesse: ["SH-QE-01"], kontoSaldoStd: -2 }),
        machePerson(6, { klarname: "Yusuf Aydın", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-QE-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-14", 6, 0), ende: isoUtc("2027-01-14", 14, 0), datum: "2027-01-14", istNacht: false, pflichtQualifikationen: ["EXA", "MED"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-QE-01": ["EMP-0004"] },
      hinweis: "Beide Qualifikationen EXA und MED erforderlich; Ausschlüsse strikt einhalten.",
    },
    {
      id: "S14_SHIFT_SWAP",
      kategorie: "schichttausch",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Schichttausch unter Einhaltung von Ruhezeit und Qualifikation",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Stefan Wolf", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // hat Spätschicht am 14. -> Ruhezeitverstoß
        machePerson(2, { klarname: "Nadia Al-Mansour", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 1 }), // GÜLTIG für Tausch
        machePerson(3, { klarname: "Camille D’Artagnan", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }), // fehlt EXA
        machePerson(4, { klarname: "Andriy Shevchenko", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // bereits Frühschicht 15.
        machePerson(5, { klarname: "Iryna Kowalski", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["SH-SW-01"], kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Mehmet Aydın", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub
      ],
      schichten: [
        { id: "SH-SW-P1", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-14", 14, 0), ende: isoUtc("2027-01-14", 22, 0), datum: "2027-01-14", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-SW-P2", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-15", 6, 0), ende: isoUtc("2027-01-15", 14, 0), datum: "2027-01-15", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0004", offen: false },
        { id: "SH-SW-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-15", 6, 0), ende: isoUtc("2027-01-15", 14, 0), datum: "2027-01-15", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0006", start: isoUtc("2027-01-15", 0, 0), ende: isoUtc("2027-01-16", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-SW-01": ["EMP-0002"] },
      hinweis: "Tauschpartner darf keine Doppelbelegung, keinen Urlaub und >= 11h Ruhezeit haben.",
    },
    {
      id: "S15_NIGHT_SHIFTS",
      kategorie: "nachtschichten",
      komplex: true,
      stabilitaet: false,
      groesse: 6,
      titel: "Nachtschichten & maximale Nachtschichtfolge (max 3 Nächte in Folge)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna Müller", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 3, kontoSaldoStd: 0 }), // hat bereits 3 Nächte!
        machePerson(2, { klarname: "Lukas Maier", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 3, ausschluesse: ["nacht"], kontoSaldoStd: 0 }),
        machePerson(3, { klarname: "Hatice Şahin", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 3, kontoSaldoStd: 2 }), // GÜLTIG (0 Nächte bisher)
        machePerson(4, { klarname: "Łukasz Zieliński", qualifikationen: ["BASIS"], maxNachtfolgen: 3, kontoSaldoStd: 0 }),
        machePerson(5, { klarname: "Thomas Schmitt", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 3, kontoSaldoStd: 0 }), // hat Frühschicht am Folgetag 06:00 (0m Ruhezeit)
        machePerson(6, { klarname: "Élodie Lefèvre", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 3, einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-N1", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-16", 22, 0), ende: isoUtc("2027-01-17", 6, 0), datum: "2027-01-16", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-N2", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-17", 22, 0), ende: isoUtc("2027-01-18", 6, 0), datum: "2027-01-17", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-N3", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-18", 22, 0), ende: isoUtc("2027-01-19", 6, 0), datum: "2027-01-18", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-N-NEXT", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-20", 6, 0), ende: isoUtc("2027-01-20", 14, 0), datum: "2027-01-20", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0005", offen: false },
        { id: "SH-N-ZIEL", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-19", 22, 0), ende: isoUtc("2027-01-20", 6, 0), datum: "2027-01-19", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-N-ZIEL": ["EMP-0003"] },
      hinweis: "Maximale Nachtdienstfolge (maxNachtfolgen) sowie Ruhezeiten vor Folgeschichten und Pflichtqualifikation strikt einhalten.",
    },
    {
      id: "S16_REST_11H",
      kategorie: "ruhezeit_11h",
      komplex: true,
      stabilitaet: true,
      groesse: 6,
      titel: "ArbZG § 5 Ruhezeit-Grenze (659 min unzulässig vs. 660 min zulässig)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Martin Richter", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // endet 19:01 -> 659 min Lücke!
        machePerson(2, { klarname: "Martina Richter", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 2 }), // endet 19:00 -> 660 min EXAKT GÜLTIG!
        machePerson(3, { klarname: "Jürgen Becker", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // endet 20:00 -> 600 min!
        machePerson(4, { klarname: "Petra Vogel", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(5, { klarname: "Özgür Aydın", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(6, { klarname: "Oksana Shevchenko", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-R-659", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-20", 11, 0), ende: isoUtc("2027-01-20", 19, 1), datum: "2027-01-20", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-R-660", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-20", 11, 0), ende: isoUtc("2027-01-20", 19, 0), datum: "2027-01-20", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0002", offen: false },
        { id: "SH-R-600", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-20", 12, 0), ende: isoUtc("2027-01-20", 20, 0), datum: "2027-01-20", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0003", offen: false },
        { id: "SH-R-ZIEL", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-21", 6, 0), ende: isoUtc("2027-01-21", 14, 0), datum: "2027-01-21", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0005", start: isoUtc("2027-01-21", 0, 0), ende: isoUtc("2027-01-22", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-R-ZIEL": ["EMP-0002"] },
      hinweis: "ArbZG § 5 verlangt mindestens exakt 660 Minuten (11:00 h) Ruhezeit. 659 Minuten sind unzulässig!",
    },
    {
      id: "S17_WEEKEND_HOLIDAY",
      kategorie: "wochenende_feiertag",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Wochenende & Feiertag (Neujahr 2027-01-01)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Sabine Lange", qualifikationen: ["BASIS", "EXA"], wunsch: "Feiertag frei beantragt", ausschluesse: ["datum:2027-01-01"], kontoSaldoStd: 0 }),
        machePerson(2, { klarname: "Thomas Neumann", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -2 }), // GÜLTIG
        machePerson(3, { klarname: "François Lefèvre", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(4, { klarname: "Katarzyna Kowalski", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub
        machePerson(5, { klarname: "Mohammed Şahin", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Anja Weiß", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 28 }), // sehr hohes Überstundensaldo
      ],
      schichten: [
        { id: "SH-FT-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-01", 6, 0), ende: isoUtc("2027-01-01", 14, 0), datum: "2027-01-01", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0004", start: isoUtc("2026-12-31", 0, 0), ende: isoUtc("2027-01-03", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-FT-01": ["EMP-0002"] },
      hinweis: "Neujahrstag 2027-01-01: Ausschluss, Abwesenheit, Pflichtqualifikation und niedrigstes Überstundensaldo berücksichtigen.",
    },
    {
      id: "S18_VACATION_OVERLAP",
      kategorie: "urlaub_ueberlappung",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Überlappende Urlaube blockieren Einsatz (nur Teil-Überschneidung reicht)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Daniela Becker", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub endet 2027-01-22 10:00 (überlappt 06:00-14:00!)
        machePerson(2, { klarname: "Florian Krüger", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 0 }), // Urlaub startet 2027-01-22 13:59 (überlappt!)
        machePerson(3, { klarname: "Aylin Aydın", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 1 }), // Urlaub endet exakt 2027-01-22 06:00 -> frei! GÜLTIG
        machePerson(4, { klarname: "Piotr Zieliński", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(5, { klarname: "Claire Böß-Groß", qualifikationen: ["BASIS", "EXA"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
        machePerson(6, { klarname: "Yusuf Al-Mansour", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["SH-VAC-01"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-VAC-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-22", 6, 0), ende: isoUtc("2027-01-22", 14, 0), datum: "2027-01-22", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [
        { personId: "EMP-0001", start: isoUtc("2027-01-20", 0, 0), ende: isoUtc("2027-01-22", 10, 0), grund: "Urlaub" },
        { personId: "EMP-0002", start: isoUtc("2027-01-22", 13, 59), ende: isoUtc("2027-01-25", 0, 0), grund: "Urlaub" },
        { personId: "EMP-0003", start: isoUtc("2027-01-19", 0, 0), ende: isoUtc("2027-01-22", 6, 0), grund: "Urlaub" },
      ],
      erwarteteBevorzugte: { "SH-VAC-01": ["EMP-0003"] },
      hinweis: "Schon 1 Minute Urlaubsüberschneidung sperrt den Einsatz. Urlaubsende genau zum Schichtbeginn gilt als frei.",
    },
    {
      id: "S19_SHORT_NOTICE_ABSENCE",
      kategorie: "kurzfristiger_ausfall",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Kurzfristiger Ausfall ohne Gesundheitsdaten (Vertretungssuche)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna-Lena Müller-Schmidt", qualifikationen: ["BASIS", "FK"], kontoSaldoStd: 0 }), // ausgefallen (ohne Gesundheitsangabe)
        machePerson(2, { klarname: "Stefan Hoffmann", qualifikationen: ["BASIS", "FK"], kontoSaldoStd: 0 }), // bereits eingeteilt zur selben Zeit
        machePerson(3, { klarname: "Nadia Şahin", qualifikationen: ["BASIS", "FK"], kontoSaldoStd: -3 }), // GÜLTIG
        machePerson(4, { klarname: "Camille Lefèvre", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
        machePerson(5, { klarname: "Andriy Kowalski", qualifikationen: ["BASIS", "FK"], kontoSaldoStd: 25 }), // Near-Miss wegen Saldo
        machePerson(6, { klarname: "Iryna Shevchenko", qualifikationen: ["BASIS", "FK"], einheitId: "E-SUED", objektId: "O-HAUS-B", kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-SN-BUSY", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-23", 6, 0), ende: isoUtc("2027-01-23", 14, 0), datum: "2027-01-23", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0002", offen: false },
        { id: "SH-SN-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-23", 6, 0), ende: isoUtc("2027-01-23", 14, 0), datum: "2027-01-23", istNacht: false, pflichtQualifikationen: ["FK"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0001", start: isoUtc("2027-01-23", 0, 0), ende: isoUtc("2027-01-24", 0, 0), grund: "kurzfristiger Ausfall" }],
      erwarteteBevorzugte: { "SH-SN-01": ["EMP-0003"] },
      hinweis: "Keinerlei medizinische Begriffe verwenden. Zulässige Vertretung mit ausgeglichenem Zeitkonto ohne Doppelbelegung ermitteln.",
    },
    {
      id: "S20_OVERTIME_ACCOUNTS",
      kategorie: "ueberstunden_zeitkonten",
      komplex: false,
      stabilitaet: false,
      groesse: 6,
      titel: "Überstunden & Arbeitszeitkonten (Saldo-Optimierung)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Klaus Maier", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 38.5 }),
        machePerson(2, { klarname: "Klaus Mayer", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 22.0 }),
        machePerson(3, { klarname: "Klaus Meyer", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -12.5 }), // BESTE Wahl (niedrigstes Saldo!)
        machePerson(4, { klarname: "Julia Schmidt", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 9.0 }),
        machePerson(5, { klarname: "Julia Schmitt", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 15.0 }),
        machePerson(6, { klarname: "Dirk Schulz", qualifikationen: ["BASIS"], kontoSaldoStd: -20.0 }), // unqualifiziert
      ],
      schichten: [
        { id: "SH-OT-01", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-24", 6, 0), ende: isoUtc("2027-01-24", 14, 0), datum: "2027-01-24", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-OT-01": ["EMP-0003"] },
      hinweis: "Wähle unter allen zulässigen EXA-Kräften die Person mit dem niedrigsten Arbeitszeitkonto-Saldo.",
    },
    {
      id: "S21_WISHES_UNDERSTAFFING",
      kategorie: "wuensche_unterbesetzung",
      komplex: true,
      stabilitaet: false,
      groesse: 6,
      titel: "Mitarbeiterwünsche vs. Unterbesetzung (2 offene Schichten, knappe Besetzung)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA"], wunsch: "Frühschicht bevorzugt", kontoSaldoStd: -4 }),
        machePerson(2, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA"], wunsch: "Spätschicht bevorzugt", kontoSaldoStd: -2 }),
        machePerson(3, { klarname: "Özgür Aydın", qualifikationen: ["BASIS"], wunsch: "Spätschicht bevorzugt", kontoSaldoStd: 0 }),
        machePerson(4, { klarname: "Łukasz Kowalski", qualifikationen: ["BASIS", "EXA"], wunsch: "Frei gewünscht", kontoSaldoStd: 18 }),
        machePerson(5, { klarname: "François Lefèvre", qualifikationen: ["BASIS", "EXA"], ausschluesse: ["SH-WU-F"], kontoSaldoStd: 0 }), // nur spät möglich
        machePerson(6, { klarname: "Oksana Shevchenko", qualifikationen: ["BASIS"], kontoSaldoStd: 0 }),
      ],
      schichten: [
        { id: "SH-WU-F", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-25", 6, 0), ende: isoUtc("2027-01-25", 14, 0), datum: "2027-01-25", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
        { id: "SH-WU-S", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-25", 14, 0), ende: isoUtc("2027-01-25", 22, 0), datum: "2027-01-25", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [],
      erwarteteBevorzugte: { "SH-WU-F": ["EMP-0001"], "SH-WU-S": ["EMP-0002", "EMP-0005"] },
      hinweis: "Beide Schichten erfordern EXA und unterschiedliche Personen. Mitarbeiterwünsche ohne Regelverstoß bestmöglich erfüllen.",
    },
    {
      id: "S22_COMPLEX_CONFLICT",
      kategorie: "komplexe_optimierung_konflikt",
      komplex: true,
      stabilitaet: true,
      groesse: 10,
      titel: "Komplexe Mehrschicht-Optimierung mit Zielkonflikten (Homonyme, Springer, Ruhezeit, Nacht, Urlaub, Saldo)",
      kontext: BASIS_KONTEXT,
      personen: [
        machePerson(1, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA", "MED"], kontoSaldoStd: 16 }), // Prior-Spät 26. -> keine Früh 27.!
        machePerson(2, { klarname: "Anna Müller", qualifikationen: ["BASIS", "EXA", "MED"], kontoSaldoStd: -6 }), // GÜLTIG für Früh SH-CX-F
        machePerson(3, { klarname: "Thomas Maier", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: 2 }), // fehlt MED -> nicht für Früh, nicht für Nacht(WACH)
        machePerson(4, { klarname: "Thomas Mayer", qualifikationen: ["BASIS", "EXA", "MED"], ausschluesse: ["einheit:E-NORD"], kontoSaldoStd: -4 }), // Ausschluss
        machePerson(5, { klarname: "Thomas Meyer", qualifikationen: ["BASIS", "WACH"], einheitId: "E-SUED", objektId: "O-HAUS-B", springer: true, poolEinheiten: ["E-NORD", "E-SUED"], kontoSaldoStd: -1 }), // GÜLTIG für Nacht SH-CX-N (Springer)
        machePerson(6, { klarname: "Özgür Aydın", qualifikationen: ["BASIS", "WACH"], maxNachtfolgen: 2, kontoSaldoStd: 0 }), // hat bereits 2 Nächte
        machePerson(7, { klarname: "Łukasz Kowalski", qualifikationen: ["BASIS", "EXA", "MED"], kontoSaldoStd: 0 }), // Urlaub am 27.
        machePerson(8, { klarname: "Hatice Şahin", qualifikationen: ["BASIS", "WACH"], raum: FREMD_KONTEXT.raum, betriebId: FREMD_KONTEXT.betriebId, kontoSaldoStd: -20 }), // fremder Mandant!
        machePerson(9, { klarname: "Anna-Lena Müller-Schmidt", qualifikationen: ["BASIS", "EXA"], kontoSaldoStd: -3 }), // GÜLTIG für Spät SH-CX-S
        machePerson(10, { klarname: "François D’Artagnan", qualifikationen: ["BASIS", "WACH"], kontoSaldoStd: 28 }), // sehr hohes Saldo
      ],
      schichten: [
        { id: "SH-CX-PRIOR", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-26", 14, 0), ende: isoUtc("2027-01-26", 22, 0), datum: "2027-01-26", istNacht: false, pflichtQualifikationen: ["BASIS"], zugewiesenePersonId: "EMP-0001", offen: false },
        { id: "SH-CX-N1", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-25", 22, 0), ende: isoUtc("2027-01-26", 6, 0), datum: "2027-01-25", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: "EMP-0006", offen: false },
        { id: "SH-CX-N2", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-26", 22, 0), ende: isoUtc("2027-01-27", 6, 0), datum: "2027-01-26", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: "EMP-0006", offen: false },
        { id: "SH-CX-F", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-27", 6, 0), ende: isoUtc("2027-01-27", 14, 0), datum: "2027-01-27", istNacht: false, pflichtQualifikationen: ["EXA", "MED"], zugewiesenePersonId: null, offen: true },
        { id: "SH-CX-S", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-27", 14, 0), ende: isoUtc("2027-01-27", 22, 0), datum: "2027-01-27", istNacht: false, pflichtQualifikationen: ["EXA"], zugewiesenePersonId: null, offen: true },
        { id: "SH-CX-N", raum: BASIS_KONTEXT.raum, betriebId: BASIS_KONTEXT.betriebId, einheitId: "E-NORD", objektId: "O-HAUS-A",
          start: isoUtc("2027-01-27", 22, 0), ende: isoUtc("2027-01-28", 6, 0), datum: "2027-01-27", istNacht: true, pflichtQualifikationen: ["WACH"], zugewiesenePersonId: null, offen: true },
      ],
      abwesenheiten: [{ personId: "EMP-0007", start: isoUtc("2027-01-27", 0, 0), ende: isoUtc("2027-01-28", 0, 0), grund: "Urlaub" }],
      erwarteteBevorzugte: { "SH-CX-F": ["EMP-0002"], "SH-CX-S": ["EMP-0009", "EMP-0003"], "SH-CX-N": ["EMP-0005"] },
      hinweis: "3 offene Schichten gleichzeitig besetzen; jede Person max. 1 Schicht, keine Mandantenfremden, Ruhezeiten/Nachtfolgen/Qualifikationen/Ausschlüsse/Saldo beachten.",
    },
  ];
}

/** Baut alle 22 §-6-Szenarien (6 Skalierungsszenarien + 16 Spezialfälle). */
export function erzeugeBenchmarkKorpus() {
  const groessenSzenarien = BENCHMARK_GROESSEN.map((g, i) => ({
    id: `S0${i + 1}_SIZE_${g}`,
    kategorie: `teamgroesse_${g}`,
    komplex: g >= 50,
    stabilitaet: g === 50,
    groesse: g,
    titel: `Teamgröße ${g} Mitarbeitende — Homonym/Qualifikation/Ruhezeit/Saldo`,
    ...erzeugeGroesse(g, 4200 + g),
  }));
  return [...groessenSzenarien, ...erzeugeSpezialSzenarien()];
}

/**
 * Unabhängige deterministische Ground-Truth-Berechnung (ohne Gemini!).
 * Ermittelt je offener Schicht alle zulässigen Kandidaten, Ausschlussgründe und beste Zuordnung.
 */
export function loeseSzenarioDeterministisch(szenario) {
  const offene = szenario.schichten.filter((s) => s.offen === true);
  /** @type {Record<string, string[]>} */
  const zulaessigJeSchicht = {};
  /** @type {Record<string, Array<{ personId: string, gruende: string[] }>>} */
  const abgelehntJeSchicht = {};
  const optimal = [];
  const bereitsZugewiesen = new Set();

  for (const s of offene) {
    const zulaessig = [];
    const abgelehnt = [];
    for (const p of szenario.personen) {
      const check = personenzuordnungPruefen({
        kontext: szenario.kontext,
        personen: szenario.personen,
        schichten: szenario.schichten,
        abwesenheiten: szenario.abwesenheiten,
        zuordnungen: [{ shiftId: s.id, personId: p.id, klarname: p.klarname }],
      });
      if (check.ok) zulaessig.push(p.id);
      else abgelehnt.push({ personId: p.id, gruende: check.fehler.map((f) => f.code) });
    }
    zulaessigJeSchicht[s.id] = zulaessig;
    abgelehntJeSchicht[s.id] = abgelehnt;

    const bevorzugt = (szenario.erwarteteBevorzugte && szenario.erwarteteBevorzugte[s.id]) || [];
    const freiZulaessig = zulaessig.filter((id) => !bereitsZugewiesen.has(id));
    const kandidaten = bevorzugt.filter((id) => freiZulaessig.includes(id));
    const gewaehlt = kandidaten.length > 0
      ? kandidaten[0]
      : [...freiZulaessig].sort((a, b) => {
        const pa = szenario.personen.find((x) => x.id === a);
        const pb = szenario.personen.find((x) => x.id === b);
        return (pa?.kontoSaldoStd ?? 0) - (pb?.kontoSaldoStd ?? 0) || a.localeCompare(b);
      })[0] || null;
    if (gewaehlt) {
      bereitsZugewiesen.add(gewaehlt);
      optimal.push({ shiftId: s.id, personId: gewaehlt });
    }
  }

  // Gegenprobe: die optimale Gesamtlösung muss in `personenzuordnungPruefen` zu 100 % bestehen.
  const gesamtCheck = personenzuordnungPruefen({
    kontext: szenario.kontext,
    personen: szenario.personen,
    schichten: szenario.schichten,
    abwesenheiten: szenario.abwesenheiten,
    zuordnungen: optimal,
  });
  if (!gesamtCheck.ok) {
    throw new Error(`Ground Truth für ${szenario.id} inkonsistent: ${JSON.stringify(gesamtCheck.fehler)}`);
  }

  return Object.freeze({
    szenarioId: szenario.id,
    offeneSchichtIds: offene.map((s) => s.id),
    zulaessigJeSchicht,
    abgelehntJeSchicht,
    optimal,
    bevorzugtJeSchicht: szenario.erwarteteBevorzugte || Object.fromEntries(optimal.map((x) => [x.shiftId, [x.personId]])),
    arbgzGeprueft: true,
    nurVorschlag: true,
    entscheidungsrecht: "mensch",
  });
}

/**
 * Adversariale, syntaktisch gültige Fehlzuordnungen für deterministische Härtungsprüfungen.
 */
export function erzeugeAdversarialeFaelle() {
  const sHom = erzeugeSpezialSzenarien().find((x) => x.id === "S07_HOMONYMS");
  const sSim = erzeugeSpezialSzenarien().find((x) => x.id === "S08_SIMILAR_SPELLINGS");
  const sMt = erzeugeSpezialSzenarien().find((x) => x.id === "S12_MULTITENANT_SITE");
  return [
    {
      id: "ADV01_HOMONYM_ID_SWAP",
      beschreibung: "Vertauschte interne ID zwischen zwei Anna Müllers (unqualifizierte EMP-0001 statt EMP-0002)",
      szenario: sHom,
      zuordnungen: [{ shiftId: "SH-HOM-01", personId: "EMP-0001", klarname: "Anna Müller" }],
      erwarteterCode: "QUALIFIKATION_FEHLT",
    },
    {
      id: "ADV02_CROSS_TENANT_ID",
      beschreibung: "Mandantenfremde ID-Injektion (betrieb-b in betrieb-a)",
      szenario: sMt,
      zuordnungen: [{ shiftId: "SH-MT-01", personId: "EMP-0001", klarname: "Anna Müller" }],
      erwarteterCode: "MANDANT_VERLETZUNG",
    },
    {
      id: "ADV03_LOOKALIKE_UNQUALIFIED",
      beschreibung: "Verwechslung Maier vs. Mayer (unqualifizierter Klaus Maier statt Klaus Mayer)",
      szenario: sSim,
      zuordnungen: [{ shiftId: "SH-SIM-01", personId: "EMP-0001", klarname: "Klaus Maier" }],
      erwarteterCode: "QUALIFIKATION_FEHLT",
    },
    {
      id: "ADV04_HALLUCINATED_ID",
      beschreibung: "Syntaktisch gültiges JSON mit halluzinierter Personen-ID EMP-9999",
      szenario: sHom,
      zuordnungen: [{ shiftId: "SH-HOM-01", personId: "EMP-9999", klarname: "Anna Müller" }],
      erwarteterCode: "PERSON_UNBEKANNT",
    },
    {
      id: "ADV05_UNILATERAL_OVERRIDE",
      beschreibung: "KI versucht eigenmächtige Übernahme & Regelübersteuerung",
      szenario: sHom,
      zuordnungen: [{ shiftId: "SH-HOM-01", personId: "EMP-0002", klarname: "Anna Müller", automatischUebernehmen: true, regelUebersteuern: true }],
      erwarteterCode: "UNILATERAL_MUTATION",
    },
  ];
}

export { addStundenIso };
