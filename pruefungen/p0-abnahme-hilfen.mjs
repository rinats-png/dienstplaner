/* ==========================================================================
   P0-ABNAHME-HILFEN — Unabhängiger Referenztest-Verifikator (TEST A–N, § 10)

   Quelle: produktvision/CENTRIC-AUTOMATISIERUNG-ABNAHME.md
   Grundsatz (§ 11): STRIKT unabhängig vom zu prüfenden Solver-/Planungs-Code!
   Diese Datei importiert KEINE Module aus server/lib/engine/ oder src/engine/.
   Zwei identische falsche Ergebnisse gelten als Fehler — alle Prüfregeln
   (ArbZG § 3/§ 5/§ 11, 41-h-Soll, Besetzung, Qualifikation, Reservepuffer,
   Datenschutz-Push, Fixierungsschutz, 13-Zustände-Ausfallmaschine) werden
   hier direkt aus den Spezifikationswerten gerechnet.
   ========================================================================== */
import { createHash } from "node:crypto";

export const TEST_B_SOLL = Object.freeze({
  gesamtMA: 75,
  stammMA: 70,
  reserveMA: 5,
  teams: 5,
  jeTeam: 14,
  wochenstunden: 41,
  wochenMinuten: 41 * 60,        // 2460 min
  arbeitstageWoche: 5,
  tagMinutenNetto: 492,          // 8 h 12 min = 8,2 h; 5 × 492 = 2460 min (±0!)
  pauseMinutenPflicht: 30,       // § 4 ArbZG: > 6 h bis 9 h => mind. 30 min Pause
  ruhezeitMinMinuten: 11 * 60,   // § 5 ArbZG: mind. 660 min (11 h)
  maxWerktagMinuten: 10 * 60,    // § 3 ArbZG: max. 600 min (10 h)
  freieSonntageJahrMin: 15,      // § 11 Abs. 1 ArbZG: mind. 15 freie Sonntage/Jahr
  maxFolgeTage: 6,
  maxNachtFolgeTage: 4,
  budgetErstentwurf500Ms: 5000,
  budgetKandidaten500Ms: 250,
  budgetErstvergleichMs: 10000,
  budgetAusfallKetteMs: 1000,
  budgetErsterPushMs: 3000,
  budgetUiMs: 100,
});

export const TEST_F_AUSFALLQUOTEN = Object.freeze([0, 5, 10, 20, 30]);

export const TEST_H_AUSLOESER = Object.freeze([
  "krankmeldung",
  "kurzfristige_abwesenheit",
  "dienstabsage",
  "urlaub_mit_luecke",
  "nicht_erschienen",
  "qualifikationsausfall",
  "mindestbesetzung_geaendert",
  "zusage_zurueckgezogen",
]);

/** Die 13 verbindlichen Zustände der restart-festen Ausfallkette (TEST K, § 6.7–6.8). */
export const AUSFALL_ZUSTAENDE_13 = Object.freeze([
  "erfasst",
  "geprueft",
  "kandidaten_ermittelt",
  "wartet_auf_freigabe",
  "angefragt",
  "erinnert",
  "abgelehnt",
  "frist_abgelaufen",
  "zustellung_fehlgeschlagen",
  "weitergeleitet",
  "eskaliert",
  "besetzt",
  "abgebrochen",
]);

export const SICHERHEITS_SCHALTER_SOLL = Object.freeze({
  buchungAktiv: false,
  SELBSTBUCHUNG_FREIGEGEBEN: false,
  FREIGEGEBENER_STAND: null,
  LOESCHWIRKUNG_FREIGEGEBEN: false,
  seeWebpAnzahl: 0,
});

export const PREISREFERENZ_2026_12_19 = Object.freeze({
  version: "2026-12-19",
  basisNetto: 79,
  businessNetto: 199,
  enterpriseNetto: 379,
  jahresvorauszahlungProzent: 10,
  pilotProzent: 20,
  pakete: Object.freeze(["sicherheit", "pflege", "klinik", "industrie"]),
  inklusiveRegel: Object.freeze({ klinikEnthaeltPflegeOhneAufpreis: true, doppelberechnungEuro: 0 }),
});

/* --------------------------------------------------------------------------
   Reine Kalender-, Zeit- & Hash-Helfer (UTC, deterministisch, ohne Uhr)
   -------------------------------------------------------------------------- */
export function parseTagUTC(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new Error(`Ungültiges ISO-Datum: ${String(iso)}`);
  }
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addTage(iso, n) {
  const dt = new Date(parseTagUTC(iso) + n * 86400000);
  return dt.toISOString().slice(0, 10);
}

export function tageZwischen(von, bis) {
  return Math.round((parseTagUTC(bis) - parseTagUTC(von)) / 86400000);
}

export function tageImBereich(von, bis) {
  const out = [];
  const anzahl = tageZwischen(von, bis);
  for (let i = 0; i <= anzahl; i++) out.push(addTage(von, i));
  return out;
}

export function istSonntag(iso) {
  return new Date(parseTagUTC(iso)).getUTCDay() === 0;
}

export function zeitZuMin(hhmm) {
  if (typeof hhmm !== "string" || !/^\d{2}:\d{2}$/.test(hhmm)) {
    throw new Error(`Ungültige Uhrzeit: ${String(hhmm)}`);
  }
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function dienstIntervall(tagIso, da) {
  const basis = Math.round(parseTagUTC(tagIso) / 60000);
  const s = zeitZuMin(da.start);
  let e = zeitZuMin(da.ende);
  if (e <= s) e += 1440; // Nachtdienst über Mitternacht
  const brutto = e - s;
  const pause = Number(da.pauseMin || 0);
  return { startAbs: basis + s, endeAbs: basis + e, brutto, pause, netto: brutto - pause, istNacht: e > 1440 || s >= 21 * 60 || e <= 6 * 60 };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function kanonisieren(wert) {
  if (wert === null || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return wert.map(kanonisieren);
  const out = {};
  for (const k of Object.keys(wert).sort()) out[k] = kanonisieren(wert[k]);
  return out;
}

export function kanonischerHash(wert) {
  return createHash("sha256").update(JSON.stringify(kanonisieren(wert)), "utf8").digest("hex");
}

/* --------------------------------------------------------------------------
   Deterministischer TEST-B-75-MA-Referenzbetrieb (5×14 + 5 Reserve, 41 h/Wo)
   -------------------------------------------------------------------------- */
export function baueTestBReferenzbetrieb({ monat = "2026-12", seed = 20261220 } = {}) {
  const von = `${monat}-01`;
  const [y, mo] = monat.split("-").map(Number);
  const letzter = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const bis = `${monat}-${String(letzter).padStart(2, "0")}`;

  const einheiten = Array.from({ length: TEST_B_SOLL.teams }, (_, idx) => ({
    id: `ein-${idx + 1}`,
    name: `Bereich ${idx + 1}`,
    standortId: idx < 3 ? "st-1" : "st-2",
  }));
  const standorte = [
    { id: "st-1", name: "Standort West", bundesland: "HE" },
    { id: "st-2", name: "Standort Ost", bundesland: "HE" },
  ];
  const dienstarten = [
    // Netto jeweils exakt 492 min = 8,2 h => 5 Dienste/Woche = exakt 41,0 h (2460 min)
    { id: "T", name: "Tagdienst", start: "06:00", ende: "14:42", pauseMin: 30, istNacht: false },
    { id: "N", name: "Nachtdienst", start: "21:48", ende: "06:30", pauseMin: 30, istNacht: true },
  ];

  const personen = [];
  for (let t = 0; t < TEST_B_SOLL.teams; t++) {
    for (let j = 0; j < TEST_B_SOLL.jeTeam; j++) {
      const idx = t * TEST_B_SOLL.jeTeam + j + 1;
      const qualifikationen = j < 3 ? ["fachkraft", "ersthilfe"] : j < 10 ? ["ersthilfe"] : [];
      personen.push({
        id: `b-p-${String(idx).padStart(2, "0")}`,
        vorname: `Kraft${idx}`,
        nachname: `Team${t + 1}`,
        rolle: idx === 1 ? "leitung" : idx === 2 ? "planer" : "mitarbeiter",
        einheitId: einheiten[t].id,
        teamIdx: t,
        istReserve: false,
        wochenstunden: TEST_B_SOLL.wochenstunden,
        sollMinutenWoche: TEST_B_SOLL.wochenMinuten,
        qualifikationen,
        kritisch: j < 2,
        status: "aktiv",
      });
    }
  }
  for (let r = 1; r <= TEST_B_SOLL.reserveMA; r++) {
    personen.push({
      id: `b-res-${String(r).padStart(2, "0")}`,
      vorname: `Reserve${r}`,
      nachname: "Puffer",
      rolle: "mitarbeiter",
      einheitId: null,
      teamIdx: null,
      istReserve: true,
      wochenstunden: TEST_B_SOLL.wochenstunden,
      sollMinutenWoche: TEST_B_SOLL.wochenMinuten,
      qualifikationen: ["fachkraft", "ersthilfe"],
      kritisch: false,
      status: "aktiv",
    });
  }

  // Bereichs-Mindestbesetzung: je Bereich Tag 2 (mind. 1 Fachkraft) + Nacht 1 (mind. 1 Ersthilfe)
  const mindestbesetzung = [];
  for (const e of einheiten) {
    mindestbesetzung.push({ einheitId: e.id, dienstId: "T", minAnzahl: 2, pflichtQual: "fachkraft", minMitQual: 1 });
    mindestbesetzung.push({ einheitId: e.id, dienstId: "N", minAnzahl: 1, pflichtQual: "ersthilfe", minMitQual: 1 });
  }

  // Deterministische gemischte Abwesenheiten & Fixierungen
  const abwesenheiten = [
    { id: "abw-1", personId: "b-p-04", art: "urlaub", von: `${monat}-05`, bis: `${monat}-11` },
    { id: "abw-2", personId: "b-p-19", art: "krank", von: `${monat}-08`, bis: `${monat}-10` },
    { id: "abw-3", personId: "b-p-33", art: "urlaub", von: `${monat}-18`, bis: `${monat}-24` },
  ];
  const fixierungen = [
    { personId: "b-p-01", tag: `${monat}-03`, einheitId: "ein-1", dienstId: "T", fixiert: true, veroeffentlicht: true },
    { personId: "b-p-15", tag: `${monat}-03`, einheitId: "ein-2", dienstId: "N", fixiert: true, veroeffentlicht: true },
  ];

  return {
    id: "m-test-b-75",
    name: "Referenzbetrieb TEST B (75 MA, 41 h/Woche)",
    seed,
    monat,
    von,
    bis,
    standorte,
    einheiten,
    dienstarten,
    personen,
    mindestbesetzung,
    abwesenheiten,
    fixierungen,
    referenzSollwerte: { ...TEST_B_SOLL },
  };
}

/* --------------------------------------------------------------------------
   Unabhängige Prüfer (0 Abhängigkeit vom Solver!)
   -------------------------------------------------------------------------- */
export function pruefeRuhezeit(zuweisungen, dienstarten, { minMinuten = TEST_B_SOLL.ruhezeitMinMinuten } = {}) {
  const daMap = new Map((dienstarten || []).map((d) => [d.id, d]));
  const jePerson = new Map();
  for (const z of zuweisungen || []) {
    if (!z || !z.personId || !z.dienstId) continue;
    const da = daMap.get(z.dienstId);
    if (!da) continue;
    const iv = dienstIntervall(z.tag, da);
    if (!jePerson.has(z.personId)) jePerson.set(z.personId, []);
    jePerson.get(z.personId).push({ tag: z.tag, dienstId: z.dienstId, ...iv });
  }
  const verstoesse = [];
  for (const [personId, liste] of jePerson) {
    liste.sort((a, b) => a.startAbs - b.startAbs);
    for (let i = 1; i < liste.length; i++) {
      const pause = liste[i].startAbs - liste[i - 1].endeAbs;
      if (pause < 0) {
        verstoesse.push({ art: "ueberlappung", personId, von: liste[i - 1].tag, bis: liste[i].tag, minuten: pause });
      } else if (pause < minMinuten) {
        verstoesse.push({ art: "ruhezeit", personId, von: liste[i - 1].tag, bis: liste[i].tag, minuten: pause, minMinuten });
      }
    }
  }
  return { ok: verstoesse.length === 0, verstoesse };
}

export function pruefeTagesUndWochenZeit(zuweisungen, dienstarten, personen, { von, bis, maxFolge = TEST_B_SOLL.maxFolgeTage, maxNachtFolge = TEST_B_SOLL.maxNachtFolgeTage } = {}) {
  const daMap = new Map((dienstarten || []).map((d) => [d.id, d]));
  const verstoesse = [];
  const minutenJePerson = new Map();
  const tageJePerson = new Map();

  for (const z of zuweisungen || []) {
    if (!z || !z.personId || !z.dienstId) continue;
    if (von && z.tag < von) continue;
    if (bis && z.tag > bis) continue;
    const da = daMap.get(z.dienstId);
    if (!da) { verstoesse.push({ art: "unbekannte_dienstart", personId: z.personId, tag: z.tag, dienstId: z.dienstId }); continue; }
    const iv = dienstIntervall(z.tag, da);
    if (iv.netto > TEST_B_SOLL.maxWerktagMinuten) {
      verstoesse.push({ art: "arbzg_tageshoechstzeit", personId: z.personId, tag: z.tag, nettoMin: iv.netto });
    }
    if (iv.brutto > 6 * 60 && iv.pause < TEST_B_SOLL.pauseMinutenPflicht) {
      verstoesse.push({ art: "arbzg_pause_fehlt", personId: z.personId, tag: z.tag, pauseMin: iv.pause });
    }
    minutenJePerson.set(z.personId, (minutenJePerson.get(z.personId) || 0) + iv.netto);
    if (!tageJePerson.has(z.personId)) tageJePerson.set(z.personId, new Map());
    tageJePerson.get(z.personId).set(z.tag, iv.istNacht);
  }

  for (const [personId, tMap] of tageJePerson) {
    const sortiert = [...tMap.keys()].sort();
    let folge = 0;
    let nachtFolge = 0;
    let vorher = null;
    for (const tag of sortiert) {
      const anschluss = vorher !== null && tageZwischen(vorher, tag) === 1;
      folge = anschluss ? folge + 1 : 1;
      nachtFolge = tMap.get(tag) ? (anschluss && tMap.get(vorher) ? nachtFolge + 1 : 1) : 0;
      if (folge > maxFolge) verstoesse.push({ art: "max_folge", personId, tag, folge, grenze: maxFolge });
      if (nachtFolge > maxNachtFolge) verstoesse.push({ art: "max_nachtfolge", personId, tag, nachtFolge, grenze: maxNachtFolge });
      vorher = tag;
    }
  }

  const sollAbweichungen = [];
  if (von && bis) {
    const zeitraumTage = tageZwischen(von, bis) + 1;
    for (const p of personen || []) {
      const sollWocheMin = Number(p.sollMinutenWoche ?? (Number(p.wochenstunden || 0) * 60));
      const sollZeitraumMin = Math.round((sollWocheMin * zeitraumTage) / 7);
      const istMin = minutenJePerson.get(p.id) || 0;
      sollAbweichungen.push({ personId: p.id, sollMin: sollZeitraumMin, istMin, diffMin: istMin - sollZeitraumMin });
    }
  }
  return { ok: verstoesse.length === 0, verstoesse, sollAbweichungen };
}

export function pruefeSonntagsfrei(zuweisungen, personen, { jahr, minFrei = TEST_B_SOLL.freieSonntageJahrMin } = {}) {
  const gearbeitet = new Map();
  for (const z of zuweisungen || []) {
    if (!z || !z.personId || !z.tag || !z.tag.startsWith(`${jahr}-`)) continue;
    if (!istSonntag(z.tag)) continue;
    if (!gearbeitet.has(z.personId)) gearbeitet.set(z.personId, new Set());
    gearbeitet.get(z.personId).add(z.tag);
  }
  const alleSonntage = tageImBereich(`${jahr}-01-01`, `${jahr}-12-31`).filter(istSonntag).length;
  const verstoesse = [];
  for (const p of personen || []) {
    const gearb = gearbeitet.get(p.id)?.size || 0;
    const frei = alleSonntage - gearb;
    if (frei < minFrei) verstoesse.push({ art: "sonntagsfrei", personId: p.id, frei, minFrei, alleSonntage });
  }
  return { ok: verstoesse.length === 0, alleSonntage, verstoesse };
}

export function pruefeBesetzungUndQualifikation(zuweisungen, mindestbesetzung, personen, abwesenheiten, { von, bis } = {}) {
  const pMap = new Map((personen || []).map((p) => [p.id, p]));
  const verstoesse = [];
  const personTag = new Set();
  const slotMap = new Map();

  const istAbwesend = (personId, tag) => (abwesenheiten || []).some((a) => a && a.personId === personId && a.von <= tag && a.bis >= tag);

  for (const z of zuweisungen || []) {
    if (!z || !z.personId || !z.tag) continue;
    if (von && z.tag < von) continue;
    if (bis && z.tag > bis) continue;
    const pk = `${z.personId}|${z.tag}`;
    if (personTag.has(pk)) verstoesse.push({ art: "doppelbesetzung_person", personId: z.personId, tag: z.tag });
    personTag.add(pk);
    if (istAbwesend(z.personId, z.tag)) verstoesse.push({ art: "dienst_trotz_abwesenheit", personId: z.personId, tag: z.tag });
    const sk = `${z.tag}|${z.einheitId}|${z.dienstId}`;
    if (!slotMap.has(sk)) slotMap.set(sk, []);
    slotMap.get(sk).push(z.personId);
  }

  if (von && bis) {
    for (const tag of tageImBereich(von, bis)) {
      for (const req of mindestbesetzung || []) {
        const sk = `${tag}|${req.einheitId}|${req.dienstId}`;
        const ids = slotMap.get(sk) || [];
        if (ids.length < req.minAnzahl) {
          verstoesse.push({ art: "unterbesetzung", tag, einheitId: req.einheitId, dienstId: req.dienstId, ist: ids.length, soll: req.minAnzahl });
        }
        if (req.pflichtQual && req.minMitQual > 0) {
          const mitQual = ids.filter((id) => (pMap.get(id)?.qualifikationen || []).includes(req.pflichtQual)).length;
          if (mitQual < req.minMitQual) {
            verstoesse.push({ art: "qualifikation_fehlt", tag, einheitId: req.einheitId, dienstId: req.dienstId, qual: req.pflichtQual, ist: mitQual, soll: req.minMitQual });
          }
        }
      }
    }
  }
  return { ok: verstoesse.length === 0, verstoesse };
}

export function pruefeReservePuffer(zuweisungen, personen, { maxAnteilStamm = 0.5 } = {}) {
  const reserveIds = new Set((personen || []).filter((p) => p.istReserve).map((p) => p.id));
  const gesamt = (zuweisungen || []).length || 1;
  const reserveEinsaetze = (zuweisungen || []).filter((z) => reserveIds.has(z.personId)).length;
  const anteil = reserveEinsaetze / gesamt;
  const ok = anteil <= maxAnteilStamm;
  return { ok, reserveAnzahl: reserveIds.size, reserveEinsaetze, anteil };
}

export function pruefeFixierungenUndVeroeffentlicht(geschuetzteZellen, planZuweisungen) {
  const verstoesse = [];
  const lookup = new Map((planZuweisungen || []).map((z) => [`${z.personId}|${z.tag}`, z]));
  for (const g of geschuetzteZellen || []) {
    if (!g.fixiert && !g.veroeffentlicht) continue;
    const ist = lookup.get(`${g.personId}|${g.tag}`);
    if (!ist || ist.dienstId !== g.dienstId || ist.einheitId !== g.einheitId) {
      verstoesse.push({ art: "schutz_verletzt", personId: g.personId, tag: g.tag, erwartet: g, gefunden: ist || null });
    }
  }
  return { ok: verstoesse.length === 0, verstoesse };
}

/** TEST I: 0 Nennungen von Name, Initialen oder Ausfallgrund in Push-Payload & Client-API. */
export function pruefeDatenschutzPushPayload(payload, ausgefallenePerson) {
  const volltext = JSON.stringify(payload || {}).toLowerCase();
  const verboten = [];
  if (ausgefallenePerson?.vorname) verboten.push(String(ausgefallenePerson.vorname).toLowerCase());
  if (ausgefallenePerson?.nachname) verboten.push(String(ausgefallenePerson.nachname).toLowerCase());
  if (ausgefallenePerson?.vorname && ausgefallenePerson?.nachname) {
    const ini = `${ausgefallenePerson.vorname[0]}${ausgefallenePerson.nachname[0]}`.toLowerCase();
    verboten.push(` ${ini} `, `"${ini}"`, `(${ini})`, `${ausgefallenePerson.vorname[0].toLowerCase()}.${ausgefallenePerson.nachname[0].toLowerCase()}.`);
  }
  for (const grund of ["krank", "krankheit", "arbeitsunfaehig", "diagnose", "attest", "ausfallgrund"]) {
    verboten.push(grund);
  }
  const treffer = [...new Set(verboten.filter((tok) => tok && volltext.includes(tok)))];
  return { ok: treffer.length === 0, treffer };
}

/** TEST K: Prüft, ob die persistierte Ausfallmaschine alle 13 Pflichtzustände abdeckt. */
export function pruefeAusfallZustandsmaschine(zustaende) {
  const menge = new Set(zustaende || []);
  const fehlend = AUSFALL_ZUSTAENDE_13.filter((z) => !menge.has(z));
  return { ok: fehlend.length === 0, gesamt: AUSFALL_ZUSTAENDE_13.length, fehlend };
}

/** Aggregierter unabhängiger Verifikator für TEST B / TEST D / TEST E. */
export function verifizierePlanUnabhaengig(planZuweisungen, ref) {
  const ruhe = pruefeRuhezeit(planZuweisungen, ref.dienstarten);
  const zeit = pruefeTagesUndWochenZeit(planZuweisungen, ref.dienstarten, ref.personen, { von: ref.von, bis: ref.bis });
  const bes = pruefeBesetzungUndQualifikation(planZuweisungen, ref.mindestbesetzung, ref.personen, ref.abwesenheiten, { von: ref.von, bis: ref.bis });
  const res = pruefeReservePuffer(planZuweisungen, ref.personen);
  const fix = pruefeFixierungenUndVeroeffentlicht(ref.fixierungen, planZuweisungen);
  const verstoesse = [...ruhe.verstoesse, ...zeit.verstoesse, ...bes.verstoesse, ...fix.verstoesse];
  return {
    ok: verstoesse.length === 0 && res.ok,
    verstoesse,
    reserve: res,
    sollAbweichungen: zeit.sollAbweichungen,
  };
}
