/* ==========================================================================
   CRYSTAL-R7 (V3 § 14) — Deterministische synthetische Referenzfirma

   Liefert eine vollständig eingerichtete Testfirma (0 echte Kundendaten)
   exakt passend zur Crystal-1.5-Referenz:
   - 3 Standorte (Campus West, Logistik Nord, City Quartier)
   - 3 Schichten (Früh, Spät, Nacht)
   - 21 erforderliche Besetzungen heute, 19 besetzt, 2 offen
   - 3 offene Anträge + geplante Übergabe um 14:00
   - Großbestand-Szenario (Standard: 500 Personen) für Last-/Planprüfungen
   ========================================================================== */

export const REFERENZ_SCHICHTEN = Object.freeze([
  { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", farbe: "#A74D31", sollJeStandort: 3 },
  { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", farbe: "#986515", sollJeStandort: 2 },
  { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", farbe: "#355C7D", sollJeStandort: 2 },
]);

/** 21-tägiger Standard-Rotationszyklus (5×F, 2×frei, 5×S, 2×frei, 5×N, 2×frei) für farbige Monatsplan-Chips. */
export const REFERENZ_ZYKLUS = Object.freeze({
  wochen: 3,
  tage: Object.freeze([
    "F", "F", "F", "F", "F", "-", "-",
    "S", "S", "S", "S", "S", "-", "-",
    "N", "N", "N", "N", "N", "-", "-",
  ]),
});

export const REFERENZ_STANDORTE = Object.freeze([
  { id: "st-west", name: "Campus West", bundesland: "HE" },
  { id: "st-nord", name: "Logistik Nord", bundesland: "HE" },
  { id: "st-city", name: "City Quartier", bundesland: "HE" },
]);

/** Baut einen realitätsnahen CENTRIC-Mindestbedarf je Dienstart (über alle 3 Standorte: F=9, S=6, N=6 => 21). */
function baueDienstartSchema(sch, anzahlStandorte) {
  const gesamt = sch.sollJeStandort * anzahlStandorte;
  return {
    ...sch,
    faktor: 1,
    posten: false,
    quelle: null,
    ruhezeitNeutral: false,
    rufbereitschaft: false,
    mindest: { mo_do: gesamt, fr: gesamt, sa: gesamt, so: gesamt },
    mindestQual: {},
  };
}

/** Erzeugt die deterministische 21/19/2-Referenzfirma im echten CENTRIC-Mandantenschema. */
export function baueReferenzfirma({ monat = "2026-12", tag = "2026-12-15", anker = "2026-01-05" } = {}) {
  const standorte = REFERENZ_STANDORTE.map((s) => ({ ...s }));
  const sollJeEinheit = Object.fromEntries(REFERENZ_SCHICHTEN.map((s) => [s.id, s.sollJeStandort]));
  const einheiten = standorte.map((s, idx) => ({
    id: `ein-${idx + 1}`,
    name: s.name,
    standortId: s.id,
    versatzTage: idx * 4,
    farbe: ["#A74D31", "#3E6036", "#355C7D"][idx],
    soll: { ...sollJeEinheit },
  }));

  // 21 Planplätze: 3 Standorte × (3 Früh + 2 Spät + 2 Nacht) = 21.
  // 2 bewusst unbesetzte Dienste: Logistik Nord Spät & City Quartier Nacht => 19 besetzt, 2 offen.
  const luecken = new Set(["st-nord|S", "st-city|N"]);
  const besetzungen = [];
  const personen = [];
  const abweichungen = {};
  let pNr = 1;

  for (const [sIdx, st] of standorte.entries()) {
    for (const sch of REFERENZ_SCHICHTEN) {
      for (let slot = 0; slot < sch.sollJeStandort; slot++) {
        const istLuecke = slot === sch.sollJeStandort - 1 && luecken.has(`${st.id}|${sch.id}`);
        if (istLuecke) {
          besetzungen.push({
            tag,
            standortId: st.id,
            einheitId: einheiten[sIdx].id,
            schichtId: sch.id,
            slot,
            status: "offen",
            personId: null,
          });
        } else {
          const id = `ref-p-${String(pNr).padStart(2, "0")}`;
          const rolle = pNr === 1 ? "leitung" : pNr === 2 ? "planer" : "mitarbeiter";
          personen.push({
            id,
            vorname: rolle === "leitung" ? "Anna" : `Kraft${pNr}`,
            nachname: rolle === "leitung" ? "Weber" : `Beispiel${sIdx + 1}`,
            rolle,
            personalnummer: `REF-${String(pNr).padStart(3, "0")}`,
            status: "aktiv",
            eintritt: "2025-01-01",
            bereich: rolle === "leitung" || rolle === "planer" ? "ALLE" : einheiten[sIdx].id,
            zugehoerigkeit: [{ einheitId: einheiten[sIdx].id, ab: "2025-01-01" }],
            wochenstunden: 39,
            arbeitstageWoche: 5,
            arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
            urlaubsanspruch: 30,
            imSchichtdienst: true,
          });
          // Echtes CENTRIC-Abweichungsformat ("<personId>|<tag>" => "<dienstId>"), garantiert exakt 19/21 am Stichtag.
          abweichungen[`${id}|${tag}`] = sch.id;
          besetzungen.push({
            tag,
            standortId: st.id,
            einheitId: einheiten[sIdx].id,
            schichtId: sch.id,
            slot,
            status: "besetzt",
            personId: id,
          });
          pNr++;
        }
      }
    }
  }

  const antraege = [
    { id: "ref-a-1", personId: "ref-p-04", art: "urlaub", von: `${monat}-21`, bis: `${monat}-23`, status: "offen", grund: "Erholungsurlaub" },
    { id: "ref-a-2", personId: "ref-p-08", art: "tausch", von: `${monat}-18`, bis: `${monat}-18`, status: "offen", grund: "Schichttausch" },
    { id: "ref-a-3", personId: "ref-p-12", art: "frei", von: `${monat}-26`, bis: `${monat}-26`, status: "offen", grund: "Wunschfrei" },
  ];

  return {
    id: "m-ref-crystal15",
    name: "Referenzbetrieb Crystal 1.5 (Synthetisch)",
    email: "referenz@example.invalid",
    bundesland: "HE",
    einheitLabel: "Standort",
    monat,
    stichtag: tag,
    anker,
    zyklus: { wochen: REFERENZ_ZYKLUS.wochen, tage: [...REFERENZ_ZYKLUS.tage] },
    standorte,
    einheiten,
    dienstarten: REFERENZ_SCHICHTEN.map((s) => baueDienstartSchema(s, standorte.length)),
    personen,
    besetzungen,
    abweichungen,
    abwesenheiten: [],
    antraege,
    uebergabe: { zeit: "14:00", hinweis: "Geplante Übergabe Früh → Spät", teilnehmer: ["ref-p-01", "ref-p-02"] },
    kennzahlen: {
      erforderlich: besetzungen.length,
      besetzt: besetzungen.filter((b) => b.status === "besetzt").length,
      offen: besetzungen.filter((b) => b.status === "offen").length,
    },
  };
}

/** Deterministisches Großbestand-Szenario für skalierbare Performance-/Viewport-Proben. */
export function baueGrossbestandSzenario({ anzahlPersonen = 500, monat = "2026-12" } = {}) {
  const basis = baueReferenzfirma({ monat });
  const personen = [];
  for (let i = 1; i <= anzahlPersonen; i++) {
    const eIdx = (i - 1) % basis.einheiten.length;
    personen.push({
      id: `gb-p-${String(i).padStart(4, "0")}`,
      vorname: `Team${(i % 20) + 1}`,
      nachname: `Person${String(i).padStart(4, "0")}`,
      rolle: i === 1 ? "leitung" : i <= 6 ? "planer" : "mitarbeiter",
      personalnummer: `GB-${String(i).padStart(4, "0")}`,
      status: "aktiv",
      eintritt: "2024-01-01",
      bereich: i <= 6 ? "ALLE" : basis.einheiten[eIdx].id,
      zugehoerigkeit: [{ einheitId: basis.einheiten[eIdx].id, ab: "2024-01-01" }],
      wochenstunden: 39,
      arbeitstageWoche: 5,
      urlaubsanspruch: 30,
      imSchichtdienst: i > 6,
    });
  }
  return {
    ...basis,
    id: `m-gb-${anzahlPersonen}`,
    name: `Referenz-Großbestand ${anzahlPersonen} MA (Synthetisch)`,
    personen,
    istGrossbestand: true,
    anzahlPersonen,
  };
}

/** Prüft alle mathematischen Pflicht-Invarianten der synthetischen Referenzfirma. */
export function pruefeReferenzfirma(firma) {
  const fehler = [];
  if (!firma || typeof firma !== "object") return { ok: false, fehler: ["Referenzfirma fehlt"] };
  if ((firma.standorte || []).length !== 3) fehler.push(`Erwartet 3 Standorte, gefunden ${(firma.standorte || []).length}`);
  if ((firma.dienstarten || []).length !== 3) fehler.push(`Erwartet 3 Schichten, gefunden ${(firma.dienstarten || []).length}`);
  const b = firma.besetzungen || [];
  const erf = b.length;
  const bes = b.filter((x) => x.status === "besetzt").length;
  const off = b.filter((x) => x.status === "offen").length;
  if (erf !== 21) fehler.push(`Erwartet 21 erforderliche Besetzungen, gefunden ${erf}`);
  if (bes !== 19) fehler.push(`Erwartet 19 besetzte Dienste, gefunden ${bes}`);
  if (off !== 2) fehler.push(`Erwartet 2 offene Dienste, gefunden ${off}`);
  const offAntr = (firma.antraege || []).filter((a) => a.status === "offen").length;
  if (offAntr < 1) fehler.push("Mindestens 1 offener Antrag erforderlich");
  if (!firma.uebergabe || !firma.uebergabe.zeit) fehler.push("Geplante Übergabe fehlt");
  return { ok: fehler.length === 0, fehler, kennzahlen: { erforderlich: erf, besetzt: bes, offen: off, offeneAntraege: offAntr } };
}
