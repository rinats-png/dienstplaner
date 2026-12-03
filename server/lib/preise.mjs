/* ==========================================================================
   PREISQUELLE — eine gemeinsame, versionierte Quelle (Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7,
   docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md)

   Website, Rechner, Betreiberkonsole, Kundenverwaltung, Paketverwaltung, Rechnungsausgang und Doku lesen die Zahlen
   nur von hier. Eine Preisversion wird nie geändert, nur eine neue angehängt: Ein Vertrag behält die Version, unter der
   er geschlossen wurde (P-7, keine Rückwirkung). Ein Bestand ohne Versionsangabe stammt aus der Zeit vor dem 03.12.2026
   und rechnet mit der alten Fassung.

   Was hier NICHT entschieden wird: ob ein Paket buchbar ist (Zustand 5, nur Betreiberfreigabe im Code,
   server/lib/paketstand.mjs) und ob für ein Paket ein Abrechnungsgrund vorliegt (ausdrückliche Zustimmung, Vertrag).
   Beides reicht der Aufrufer als `berechenbar` herein; Test- und Pilotbetrieb lösen nie Kosten aus.
   ========================================================================== */

const tief = (o) => {
  if (o && typeof o === "object") { for (const v of Object.values(o)) tief(v); Object.freeze(o); }
  return o;
};

/** Standortstaffel (P-5): Zuschlag je zusätzlichem Standort nach seiner eigenen Größe. `bis: null` = ohne Obergrenze. */
const STAFFEL = [
  { bis: 14, zuschlag: 0, label: "bis 14 Personen" },
  { bis: 40, zuschlag: 29, label: "15 – 40 Personen" },
  { bis: 80, zuschlag: 49, label: "41 – 80 Personen" },
  { bis: 150, zuschlag: 79, label: "81 – 150 Personen" },
  { bis: null, zuschlag: 119, label: "über 150 Personen" },
];

export const ALTE_PREISVERSION = "2026-11-24";
export const AKTUELLE_PREISVERSION = "2026-12-03";

export const PREISVERSIONEN = tief({
  /* Vorläufiges Preismodell (P2-39, 24.11.2026): Grundlage aller Bestände ohne Versionsangabe. Unverändert übernommen. */
  [ALTE_PREISVERSION]: {
    id: ALTE_PREISVERSION, gueltigAb: "2026-11-24", quelle: "Betreiberentscheidung P2-39 (vorläufig)",
    tarife: [
      { id: "basis", name: "Basis", grund: 89, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 279, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 2 },
    ],
    pakete: { sicherheit: 79, pflege: 89, klinik: 129, industrie: 59 },
    paketEnthaelt: {},
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 17, zuschlagspflichtigeStandorte: 10 },
    intelligence: [],
    rabatte: { jahresvorauszahlungProzent: 0, pilot: null, kumulierbar: false },
    einrichtung: null,
    testbetrieb: { tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
  /* Betreiberentscheidung 03.12.2026, Teil A. */
  [AKTUELLE_PREISVERSION]: {
    id: AKTUELLE_PREISVERSION, gueltigAb: "2026-12-03", quelle: "Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7",
    tarife: [
      { id: "basis", name: "Basis", grund: 69, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 299, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 1 },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    /* Klinik enthält Pflege ohne Doppelberechnung (P-4). */
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 16, zuschlagspflichtigeStandorte: 9 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    /* Rabatte (P-6). Koordinatorauslegung 03.12.2026, Bestätigung durch den Betreiber offen: nicht kumulierbar heißt, es
       gilt der höhere; Rabatte wirken auf Grundtarif, Planer, Standorte und Branchenpakete — nicht auf Intelligence-Tarife
       und Credit-Zusatzpakete (hartes API-Budget), nicht auf einmalige Leistungen. */
    rabatte: { jahresvorauszahlungProzent: 10, pilot: { prozent: 20, monate: 12, hoechstKunden: 10 }, kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"] },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
});

/** Eine Preisversion; eine unbekannte ist ein Programmfehler (wirft). */
export function preisversion(id) {
  if (typeof id !== "string" || !Object.hasOwn(PREISVERSIONEN, id)) throw new Error(`Unbekannte Preisversion: ${id}`);
  return PREISVERSIONEN[id];
}

/**
 * Die Preisversion eines Vertrags (Betrieb). Kein Betrieb (Angebot, Neuanlage): die aktuelle. Ein Betrieb ohne gültige
 * Versionsangabe stammt aus der Zeit davor: die alte — nie rückwirkend die neue.
 * @param {any} m Betrieb oder null
 */
export function preisversionFuer(m) {
  if (!m || typeof m !== "object") return AKTUELLE_PREISVERSION;
  return typeof m.preisversion === "string" && Object.hasOwn(PREISVERSIONEN, m.preisversion) ? m.preisversion : ALTE_PREISVERSION;
}

/**
 * Wechsel eines Bestands auf die aktuelle Preisversion — nur mit ausdrücklicher Zustimmung (wer, wann), nachvollziehbar
 * im Bestand (Koordinator 03.12.2026). Gibt einen neuen Betrieb zurück, ändert nichts in place.
 * @param {any} m Betrieb @param {{ von: string, datum: string } | null} zustimmung
 */
export function versionWechseln(m, zustimmung) {
  const von = zustimmung && typeof zustimmung.von === "string" ? zustimmung.von.trim() : "";
  if (!von || von.length > 200) return { ok: false, grund: "Es fehlt, wer dem Wechsel der Preisversion zugestimmt hat." };
  if (!TAG.test(String(zustimmung.datum))) return { ok: false, grund: "Es fehlt das Datum der Zustimmung." };
  const alt = preisversionFuer(m);
  return { ok: true, mandant: { ...m, preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmung: { von, datum: zustimmung.datum, von_version: alt, zu_version: AKTUELLE_PREISVERSION } } };
}

export const tarifVon =(v, id) => v.tarife.find((t) => t.id === id) || null;

/** Zuschlag eines zusätzlichen Standorts nach seiner Größe. */
export function standortZuschlagFuer(v, personen) {
  const n = Math.max(0, Math.round(Number(personen) || 0));
  const b = v.standortStaffel.find((x) => x.bis === null || n <= x.bis);
  return b ? b.zuschlag : 0;
}

/** Pilotrabatt nur für die ersten zehn Pilotkunden (P-6); `nummer` ist die laufende Nummer ab 1. */
export const pilotrabattZulaessig = (nummer, v = preisversion(AKTUELLE_PREISVERSION)) =>
  !!v.rabatte.pilot && Number.isInteger(nummer) && nummer >= 1 && nummer <= v.rabatte.pilot.hoechstKunden;

/** Regeln des Testbetriebs (P-6): 30 Tage, ohne Zahlungsdaten, ohne automatische Verlängerung, ohne Kosten. */
export const testbetriebRegeln = (v = preisversion(AKTUELLE_PREISVERSION)) => ({ ...v.testbetrieb });

const runde = (x) => Math.round(x * 100) / 100;
const monatePlus = (tag, n) => {
  const [j, mo] = tag.split("-").map(Number);
  const z = j * 12 + (mo - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}-${tag.slice(8, 10)}`;
};
const TAG = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Der Monatspreis (netto) aus einer Preisversion.
 *
 * @param {string} versionId Preisversion (des Vertrags; für ein Angebot die aktuelle)
 * @param {{ tarif: string, planer: number, standortPersonen: number[], pakete?: string[], inklusivPaket?: string,
 *   intelligence?: string|null, zahlweise?: "monat"|"jahr", pilotrabatt?: { seit: string, nummer: number }|null,
 *   stichtag?: string, berechenbar?: (paketId: string) => boolean, testbetrieb?: boolean }} e
 *   berechenbar: ob für ein gebuchtes Paket ein Abrechnungsgrund vorliegt (Zustand 5, ausdrückliche Zustimmung, kein
 *   Pilot). Vorgabe für ein Angebot ohne Betrieb: ja. testbetrieb: alles 0 (P-6).
 */
export function preisRechnen(versionId, e) {
  const v = preisversion(versionId);
  const t = tarifVon(v, e && e.tarif);
  if (!t) throw new Error(`Unbekannter Tarif: ${e && e.tarif}`);
  const gebucht = [...new Set(e.pakete || [])];
  for (const id of gebucht) if (!Object.hasOwn(v.pakete, id)) throw new Error(`Unbekanntes Paket: ${id}`);
  const intel = e.intelligence ? v.intelligence.find((x) => x.id === e.intelligence) : null;
  if (e.intelligence && !intel) throw new Error(`Unbekannter Intelligence-Tarif: ${e.intelligence}`);
  const berechenbar = typeof e.berechenbar === "function" ? e.berechenbar : () => true;

  /** @type {any[]} */
  const posten = [{ art: "grund", id: t.id, text: `Grundtarif ${t.name}`, betrag: t.grund }];
  const planer = Math.max(0, Math.round(Number(e.planer) || 0));
  const zusatz = Math.max(0, planer - t.planerInklusive);
  if (zusatz) posten.push({ art: "planer", text: "Zusätzliche Planer", menge: zusatz, einzel: v.zusatzPlaner, betrag: zusatz * v.zusatzPlaner });

  const sortiert = [...(e.standortPersonen || [])].map((n) => Math.max(0, Math.round(Number(n) || 0))).sort((a, b) => b - a);
  const zusatzStandorte = sortiert.slice(t.standorteInklusive);
  for (const n of zusatzStandorte) posten.push({ art: "standort", text: `Zusätzlicher Standort (${n} Personen)`, personen: n, betrag: standortZuschlagFuer(v, n) });

  /* Pakete: in einem anderen gebuchten Paket enthalten → 0; ohne Abrechnungsgrund → nicht berechnet, belegt keinen
     Inklusivplatz; sonst nach Preis absteigend, die ersten `paketeInklusive` (Vorgabe: das teuerste, auf Wunsch ein
     anderes gebuchtes) inklusive. */
  const enthaltenIn = (id) => gebucht.find((g) => g !== id && (v.paketEnthaelt[g] || []).includes(id)) || null;
  const zaehlend = gebucht.filter((id) => !enthaltenIn(id) && berechenbar(id)).sort((a, b) => v.pakete[b] - v.pakete[a] || a.localeCompare(b));
  const wunsch = e.inklusivPaket && zaehlend.includes(e.inklusivPaket) ? e.inklusivPaket : null;
  const reihe = wunsch ? [wunsch, ...zaehlend.filter((x) => x !== wunsch)] : zaehlend;
  const inklusive = new Set(reihe.slice(0, t.paketeInklusive));
  for (const id of zaehlend) posten.push({ art: "paket", id, preis: v.pakete[id], status: inklusive.has(id) ? "inklusive" : "berechnet", betrag: inklusive.has(id) ? 0 : v.pakete[id] });
  for (const id of gebucht.filter((x) => enthaltenIn(x))) posten.push({ art: "paket", id, preis: v.pakete[id], status: `in ${enthaltenIn(id) === "klinik" ? "Klinik" : enthaltenIn(id)} enthalten`, betrag: 0 });
  for (const id of gebucht.filter((x) => !enthaltenIn(x) && !berechenbar(x))) posten.push({ art: "paket", id, preis: v.pakete[id], status: "nicht berechnet", betrag: 0 });

  if (intel) posten.push({ art: "intelligence", id: intel.id, text: intel.name, credits: intel.credits, betrag: intel.preis });

  const zwischensumme = runde(posten.reduce((a, p) => a + p.betrag, 0));

  /* Rabatte (P-6): nicht kumulierbar — es gilt der höhere. Pilotrabatt nur für die ersten zehn, zwölf Monate ab Beginn. */
  const kandidaten = [];
  if (e.zahlweise === "jahr" && v.rabatte.jahresvorauszahlungProzent) kandidaten.push({ art: "jahresvorauszahlung", prozent: v.rabatte.jahresvorauszahlungProzent });
  const pr = e.pilotrabatt;
  if (v.rabatte.pilot && pr && TAG.test(String(pr.seit)) && pilotrabattZulaessig(pr.nummer, v)) {
    const stichtag = TAG.test(String(e.stichtag)) ? e.stichtag : pr.seit;
    if (stichtag >= pr.seit && stichtag < monatePlus(pr.seit, v.rabatte.pilot.monate)) kandidaten.push({ art: "pilot", prozent: v.rabatte.pilot.prozent, bis: monatePlus(pr.seit, v.rabatte.pilot.monate) });
  }
  kandidaten.sort((a, b) => b.prozent - a.prozent);
  const gilt = v.rabatte.gilt || [];
  const basis = runde(posten.filter((p) => gilt.includes(p.art)).reduce((a, p) => a + p.betrag, 0));
  const rabatt = kandidaten.length ? { ...kandidaten[0], basis, betrag: runde(basis * kandidaten[0].prozent / 100) } : null;

  const zuschlagspflichtig = posten.filter((p) => p.art === "standort" && p.betrag > 0).length;
  const individuellesAngebot = planer >= v.individuellAb.planer || zuschlagspflichtig >= v.individuellAb.zuschlagspflichtigeStandorte;
  const gesamt = e.testbetrieb ? 0 : runde(zwischensumme - (rabatt ? rabatt.betrag : 0));
  return { version: v.id, tarif: t.id, posten, zwischensumme, rabatt, gesamt, individuellesAngebot, testbetrieb: !!e.testbetrieb };
}

/* --------------------------------------------------------------------------
   STUFEN DER DARSTELLUNG (P-7): geplant, technisch verfügbar, freigegeben, buchbar — aus dem Paketzustand 1–5
   (server/lib/paketstand.mjs). Zustand 2 (technisch implementiert, nicht im Testbetrieb freischaltbar) ist für Kunden
   noch „geplant".
   -------------------------------------------------------------------------- */
export const PREISSTUFEN = Object.freeze(["geplant", "technisch verfügbar", "freigegeben", "buchbar"]);
export function preisstufe(zustand) {
  if (zustand >= 5) return "buchbar";
  if (zustand === 4) return "freigegeben";
  if (zustand === 3) return "technisch verfügbar";
  return "geplant";
}

/**
 * Ableitung für die Website (W4): nur Daten, JSON-fest, aus der aktuellen Version. `zustand` (Paketzustand je Paket)
 * reicht der Aufrufer herein, damit diese Datei ohne Registry auskommt; Vorgabe: Zustand 3 für alle (Stand 03.12.2026).
 * @param {(paketId: string) => number} [zustand]
 */
export function websitePreise(zustand = () => 3) {
  const v = preisversion(AKTUELLE_PREISVERSION);
  return JSON.parse(JSON.stringify({
    version: v.id, gueltigAb: v.gueltigAb,
    tarife: v.tarife,
    pakete: Object.entries(v.pakete).map(([id, preis]) => ({ id, preis, enthaelt: v.paketEnthaelt[id] || [], stufe: preisstufe(zustand(id)) })),
    zusatzPlaner: v.zusatzPlaner, standortStaffel: v.standortStaffel, individuellAb: v.individuellAb,
    intelligence: v.intelligence, rabatte: v.rabatte, einrichtung: v.einrichtung, testbetrieb: v.testbetrieb,
  }));
}
