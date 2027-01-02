/* ==========================================================================
   INTELLIGENCE — DETERMINISTISCHE PERSONENZUORDNUNGS- & RÜCKÜBERSETZUNGSPRÜFUNG

   Reines Modul außerhalb von gateway/: keine Importe aus gateway/ oder anbieter/,
   kein Netz, kein Dateizugriff, keine Umgebungsvariable.

   Verhindert adversariale, syntaktisch gültige Fehlzuordnungen (fail closed):
   - Vertauschte interne IDs zwischen Namensgleichen (Homonyme, z. B. 2× Anna Müller)
   - Mandantenfremde ID-Injektion (abweichendes raum/betriebId)
   - Standort-/Objektgrenzen-Verletzung (sofern nicht explizit als Springer/Pool erlaubt)
   - Fehlende Pflichtqualifikation oder ausdrücklicher Einsatz-Ausschluss
   - Verwechslung ähnlich geschriebener Namen (Maier/Mayer/Meyer) mit unqualifizierter Person
   - Erfundene / unbekannte Personen-IDs oder unbekannte Aliase
   - Ruhezeitverstoß (ArbZG § 5, Vorgabe 660 Minuten / 11 h inkl. Nachtschicht-Überhang)
   - Überschneidung mit Abwesenheit/Urlaub oder Doppelbelegung in derselben/überlappenden Schicht
   - Eigenmächtige Übernahme / Regelübersteuerung durch KI (K04: Mensch entscheidet)
   ========================================================================== */

import { istMinderjaehrigAm } from "../../schutzpruefung.mjs";

export const ARBGZ_MIN_RUHEZEIT_MIN = 660;
export const JUGEND_MIN_RUHEZEIT_MIN = 720;
const INTERNE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const MANDANT_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const ALIAS_RE = /^P_[BCDFGHJKLMNPQRSTVWXZ]{8}$/;
const ALIAS_IM_TEXT_RE = /\b[PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/g;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const istEinfachesObjekt = (w) => {
  if (!w || typeof w !== "object" || Array.isArray(w)) return false;
  const proto = Object.getPrototypeOf(w);
  return proto === Object.prototype || proto === null;
};

const normName = (s) => (typeof s === "string"
  ? s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE")
  : "");

const hatVerboteneSchluessel = (obj) => {
  for (const k of Reflect.ownKeys(obj)) {
    if (typeof k === "string" && VERBOTENE_SCHLUESSEL.has(k)) return true;
  }
  return false;
};

const BERLIN_TAG_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const berlinKalenderTag = (ms) => {
  const teile = BERLIN_TAG_FORMAT.formatToParts(new Date(ms));
  const y = teile.find((t) => t.type === "year")?.value;
  const m = teile.find((t) => t.type === "month")?.value;
  const d = teile.find((t) => t.type === "day")?.value;
  return y && m && d ? `${y}-${m}-${d}` : new Date(ms).toISOString().slice(0, 10);
};

const istKalenderTag = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && Number.isFinite(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

const parseZeitMs = (w) => {
  if (typeof w === "number" && Number.isFinite(w)) return w;
  if (typeof w !== "string" || !w.trim()) return null;
  const ms = Date.parse(w);
  return Number.isFinite(ms) ? ms : null;
};

const zeitfensterGueltig = (start, ende) => {
  const s = parseZeitMs(start);
  const e = parseZeitMs(ende);
  if (s === null || e === null || e <= s) return null;
  return { startMs: s, endMs: e };
};

const ueberlappt = (a, b) => a.startMs < b.endMs && b.startMs < a.endMs;

const ruhezeitLueckeMin = (a, b) => {
  if (ueberlappt(a, b)) return -1;
  const lueckeMs = a.endMs <= b.startMs ? b.startMs - a.endMs : a.startMs - b.endMs;
  return lueckeMs / 60_000;
};

function aliasAusKarteAufloesen(aliasKarte, alias) {
  if (!aliasKarte || typeof alias !== "string" || !ALIAS_RE.test(alias)) return null;
  if (typeof aliasKarte.aufloesenIntern === "function") {
    const res = aliasKarte.aufloesenIntern(alias);
    if (!res || res.typ !== "person" || typeof res.id !== "string") return null;
    return res.id;
  }
  if (aliasKarte instanceof Map) {
    const res = aliasKarte.get(alias);
    return typeof res === "string" ? res : (istEinfachesObjekt(res) && res.typ === "person" && typeof res.id === "string" ? res.id : null);
  }
  return null;
}

function unilaetereEntscheidungFehler(obj, shiftId) {
  const fehler = [];
  if (obj.automatischUebernehmen === true) {
    fehler.push({ code: "UNILATERAL_MUTATION", shiftId, detail: "KI darf keine automatische Planübernahme anweisen." });
  }
  if (obj.regelUebersteuern === true) {
    fehler.push({ code: "REGEL_UEBERSTEUERUNG", shiftId, detail: "KI darf keine gesetzlichen oder betrieblichen Regeln übersteuern." });
  }
  if (obj.veroeffentlicht === true) {
    fehler.push({ code: "VEROEFFENTLICHUNG_GESPERRT", shiftId, detail: "KI-Ausgaben bleiben unveröffentlichte Entwürfe." });
  }
  if (obj.entscheidungsrecht !== undefined && obj.entscheidungsrecht !== "mensch") {
    fehler.push({ code: "ENTSCHEIDUNGSRECHT_UNGUELTIG", shiftId, detail: "Entscheidungsrecht muss beim Menschen verbleiben." });
  }
  return fehler;
}

function strListe(w) {
  if (w === undefined) return [];
  if (!Array.isArray(w) || w.some((x) => typeof x !== "string" || !x.trim())) return null;
  return w.map((x) => x.trim());
}

/**
 * Validiert vorgeschlagene Person-zu-Schicht-Zuordnungen deterministisch und fail closed.
 *
 * @param {{
 *   kontext: { raum: string, betriebId: string, minRuhezeitMin?: number },
 *   personen: Array<Record<string, any>>,
 *   schichten: Array<Record<string, any>>,
 *   abwesenheiten?: Array<Record<string, any>>,
 *   zuordnungen: Array<Record<string, any>>,
 *   aliasKarte?: any,
 *   bestaetigteZuordnungen?: Array<{ shiftId: string, personId: string }>,
 *   oberflaeche?: Record<string, any>,
 * }} eingabe
 */
export function personenzuordnungPruefen(eingabe) {
  const ablehnen = (code, detail, extra = {}) => Object.freeze({
    ok: false,
    fehler: Object.freeze([Object.freeze({ code, detail, ...extra })]),
    gepruefteZuordnungen: Object.freeze([]),
    nurVorschlag: true,
    entscheidungsrecht: "mensch",
  });

  if (!istEinfachesObjekt(eingabe) || hatVerboteneSchluessel(eingabe)) {
    return ablehnen("EINGABE_UNGUELTIG", "Eingabe ist kein gültiges einfaches Objekt.");
  }

  const { kontext, personen, schichten, abwesenheiten = [], zuordnungen, aliasKarte = null, bestaetigteZuordnungen = null, oberflaeche = null } = eingabe;
  if (!istEinfachesObjekt(kontext) || hatVerboteneSchluessel(kontext)) {
    return ablehnen("KONTEXT_UNGUELTIG", "Mandantenkontext fehlt oder ist ungültig.");
  }
  if (typeof kontext.raum !== "string" || !MANDANT_RE.test(kontext.raum)
    || typeof kontext.betriebId !== "string" || !MANDANT_RE.test(kontext.betriebId)) {
    return ablehnen("MANDANT_FEHLT", "Raum oder Betriebskennung ungültig.");
  }
  const minRuhezeitMin = kontext.minRuhezeitMin === undefined ? ARBGZ_MIN_RUHEZEIT_MIN : kontext.minRuhezeitMin;
  if (typeof minRuhezeitMin !== "number" || !Number.isFinite(minRuhezeitMin) || minRuhezeitMin < ARBGZ_MIN_RUHEZEIT_MIN) {
    /* Fail closed: Ruhezeit darf nicht unter das gesetzliche Minimum (ArbZG § 5: 11 h / 660 min) gesenkt werden. */
    return ablehnen("RUHEZEIT_VORGABE_UNGUELTIG", "Mindestruhezeit unterschreitet ArbZG § 5 (660 Minuten).");
  }

  if (oberflaeche !== null) {
    if (!istEinfachesObjekt(oberflaeche) || hatVerboteneSchluessel(oberflaeche)) {
      return ablehnen("EINGABE_UNGUELTIG", "Ausgabemetadaten ungültig.");
    }
    const metaFehler = unilaetereEntscheidungFehler(oberflaeche, undefined);
    if (metaFehler.length > 0) {
      return Object.freeze({
        ok: false,
        fehler: Object.freeze(metaFehler.map((f) => Object.freeze(f))),
        gepruefteZuordnungen: Object.freeze([]),
        nurVorschlag: true,
        entscheidungsrecht: "mensch",
      });
    }
  }

  if (!Array.isArray(personen) || !Array.isArray(schichten) || !Array.isArray(abwesenheiten) || !Array.isArray(zuordnungen)) {
    return ablehnen("EINGABE_UNGUELTIG", "Personen-, Schichten-, Abwesenheits- oder Zuordnungsliste ungültig.");
  }

  const fehler = [];
  /** @type {Map<string, any>} */
  const personenIndex = new Map();
  /** @type {Map<string, any>} */
  const fremdMandantIds = new Map();

  for (const p of personen) {
    if (!istEinfachesObjekt(p) || hatVerboteneSchluessel(p) || typeof p.id !== "string" || !INTERNE_ID_RE.test(p.id)) {
      return ablehnen("PERSONENLISTE_UNGUELTIG", "Autoritativer Personendatensatz ungültig.");
    }
    if (typeof p.raum !== "string" || !MANDANT_RE.test(p.raum) || typeof p.betriebId !== "string" || !MANDANT_RE.test(p.betriebId)) {
      return ablehnen("PERSONENLISTE_UNGUELTIG", "Mandantenbindung fehlt im Personendatensatz.");
    }
    const quals = strListe(p.qualifikationen);
    const pool = strListe(p.poolEinheiten);
    const ausschluesse = strListe(p.ausschluesse);
    if (quals === null || pool === null || ausschluesse === null) {
      return ablehnen("PERSONENLISTE_UNGUELTIG", "Qualifikationen, Pool oder Ausschlüsse ungültig.");
    }
    if (p.raum !== kontext.raum || p.betriebId !== kontext.betriebId) {
      fremdMandantIds.set(p.id, { raum: p.raum, betriebId: p.betriebId });
      continue;
    }
    if (personenIndex.has(p.id)) {
      return ablehnen("PERSON_ID_DOPPELT", "Interne Personen-ID ist im Mandanten doppelt vergeben.", { personId: p.id });
    }
    personenIndex.set(p.id, {
      id: p.id,
      klarname: typeof p.klarname === "string" ? p.klarname.normalize("NFC").trim() : "",
      raum: p.raum,
      betriebId: p.betriebId,
      einheitId: typeof p.einheitId === "string" ? p.einheitId.trim() : null,
      objektId: typeof p.objektId === "string" ? p.objektId.trim() : null,
      springer: p.springer === true,
      poolEinheiten: new Set(pool),
      qualifikationen: new Set(quals),
      ausschluesse: new Set(ausschluesse),
      maxNachtfolgen: Number.isInteger(p.maxNachtfolgen) && p.maxNachtfolgen >= 0 ? p.maxNachtfolgen : null,
      geburtstag: typeof p.geburtstag === "string" ? p.geburtstag : null,
      geburtsdatum: typeof p.geburtsdatum === "string" ? p.geburtsdatum : null,
      jugendlich: p.jugendlich === true,
    });
  }

  /** @type {Map<string, any>} */
  const schichtenIndex = new Map();
  /** @type {Map<string, Array<{ shiftId: string, startMs: number, endMs: number, istNacht: boolean, datum: string }>>} */
  const bestehendeSchichtenJePerson = new Map();
  for (const s of schichten) {
    if (!istEinfachesObjekt(s) || hatVerboteneSchluessel(s) || typeof s.id !== "string" || !INTERNE_ID_RE.test(s.id)) {
      return ablehnen("SCHICHTLISTE_UNGUELTIG", "Autoritativer Schichtdatensatz ungültig.");
    }
    const zf = zeitfensterGueltig(s.start, s.ende);
    if (!zf) return ablehnen("SCHICHTLISTE_UNGUELTIG", "Schichtzeitfenster ungültig.", { shiftId: s.id });
    if (schichtenIndex.has(s.id)) return ablehnen("SCHICHT_ID_DOPPELT", "Schicht-ID doppelt.", { shiftId: s.id });
    const requiredQuals = strListe(s.pflichtQualifikationen);
    if (requiredQuals === null) return ablehnen("SCHICHTLISTE_UNGUELTIG", "Pflichtqualifikationen ungültig.", { shiftId: s.id });
    if (s.datum !== undefined && s.datum !== null && !istKalenderTag(s.datum)) {
      return ablehnen("SCHICHTLISTE_UNGUELTIG", "Schichtdatum ungültig.", { shiftId: s.id });
    }
    const datum = typeof s.datum === "string" ? s.datum : berlinKalenderTag(zf.startMs);
    const rec = {
      id: s.id,
      raum: typeof s.raum === "string" ? s.raum : kontext.raum,
      betriebId: typeof s.betriebId === "string" ? s.betriebId : kontext.betriebId,
      einheitId: typeof s.einheitId === "string" ? s.einheitId.trim() : null,
      objektId: typeof s.objektId === "string" ? s.objektId.trim() : null,
      startMs: zf.startMs,
      endMs: zf.endMs,
      datum,
      istNacht: s.istNacht === true,
      pflichtQualifikationen: requiredQuals,
      zugewiesenePersonId: typeof s.zugewiesenePersonId === "string" ? s.zugewiesenePersonId : null,
      offen: s.offen === true,
    };
    schichtenIndex.set(s.id, rec);
    if (rec.zugewiesenePersonId && !rec.offen && rec.raum === kontext.raum && rec.betriebId === kontext.betriebId) {
      if (!bestehendeSchichtenJePerson.has(rec.zugewiesenePersonId)) bestehendeSchichtenJePerson.set(rec.zugewiesenePersonId, []);
      bestehendeSchichtenJePerson.get(rec.zugewiesenePersonId).push({
        shiftId: rec.id, startMs: rec.startMs, endMs: rec.endMs, istNacht: rec.istNacht, datum: rec.datum,
      });
    }
  }

  /** @type {Map<string, Array<{ startMs: number, endMs: number }>>} */
  const abwJePerson = new Map();
  for (const a of abwesenheiten) {
    if (!istEinfachesObjekt(a) || hatVerboteneSchluessel(a) || typeof a.personId !== "string" || !INTERNE_ID_RE.test(a.personId)) {
      return ablehnen("ABWESENHEIT_UNGUELTIG", "Abwesenheitseintrag ungültig.");
    }
    const zf = zeitfensterGueltig(a.start, a.ende);
    if (!zf) return ablehnen("ABWESENHEIT_UNGUELTIG", "Abwesenheitszeitfenster ungültig.", { personId: a.personId });
    if (!abwJePerson.has(a.personId)) abwJePerson.set(a.personId, []);
    abwJePerson.get(a.personId).push(zf);
  }

  /** @type {Map<string, Set<string>> | null} */
  let erlaubteSollPaare = null;
  if (bestaetigteZuordnungen !== null) {
    if (!Array.isArray(bestaetigteZuordnungen)) return ablehnen("EINGABE_UNGUELTIG", "Referenzzuordnungen ungültig.");
    erlaubteSollPaare = new Map();
    for (const r of bestaetigteZuordnungen) {
      if (!istEinfachesObjekt(r) || typeof r.shiftId !== "string" || typeof r.personId !== "string") {
        return ablehnen("EINGABE_UNGUELTIG", "Referenzzuordnung ungültig.");
      }
      if (!erlaubteSollPaare.has(r.shiftId)) erlaubteSollPaare.set(r.shiftId, new Set());
      erlaubteSollPaare.get(r.shiftId).add(r.personId);
    }
  }

  const geprueft = [];
  const gesehenePaare = new Set();
  const geseheneSchichten = new Set();
  /** @type {Map<string, Array<{ shiftId: string, startMs: number, endMs: number, istNacht: boolean, datum: string }>>} */
  const geplanteSchichtenJePerson = new Map();

  for (const z of zuordnungen) {
    if (!istEinfachesObjekt(z) || hatVerboteneSchluessel(z)) {
      fehler.push({ code: "ZUORDNUNG_UNGUELTIG", detail: "Zuordnungseintrag ist kein einfaches Objekt." });
      continue;
    }
    const shiftId = typeof z.shiftId === "string" && INTERNE_ID_RE.test(z.shiftId) ? z.shiftId : null;
    if (!shiftId || !schichtenIndex.has(shiftId)) {
      fehler.push({ code: "SCHICHT_UNBEKANNT", shiftId: shiftId || undefined, detail: "Schicht existiert nicht." });
      continue;
    }
    const schicht = schichtenIndex.get(shiftId);
    if (schicht.raum !== kontext.raum || schicht.betriebId !== kontext.betriebId) {
      fehler.push({ code: "MANDANT_VERLETZUNG", shiftId, detail: "Schicht gehört zu einem fremden Mandanten." });
      continue;
    }
    if (geseheneSchichten.has(shiftId)) {
      fehler.push({ code: "SCHICHT_DOPPELBELEGUNG", shiftId, detail: "Schicht wurde im Vorschlag mehrfach besetzt." });
      continue;
    }
    geseheneSchichten.add(shiftId);

    for (const mf of unilaetereEntscheidungFehler(z, shiftId)) fehler.push(mf);

    if (z.raum !== undefined && z.raum !== kontext.raum) {
      fehler.push({ code: "MANDANT_VERLETZUNG", shiftId, detail: "Vorschlag nennt fremden Raum." });
      continue;
    }
    if (z.betriebId !== undefined && z.betriebId !== kontext.betriebId) {
      fehler.push({ code: "MANDANT_VERLETZUNG", shiftId, detail: "Vorschlag nennt fremden Betrieb." });
      continue;
    }

    let personId = typeof z.personId === "string" && INTERNE_ID_RE.test(z.personId) ? z.personId : null;
    let aliasAufgeloest = null;
    if (z.personAlias !== undefined && z.personAlias !== null) {
      if (typeof z.personAlias !== "string" || !ALIAS_RE.test(z.personAlias)) {
        fehler.push({ code: "ALIAS_UNGUELTIG", shiftId, detail: "Alias-Format ungültig." });
        continue;
      }
      aliasAufgeloest = aliasAusKarteAufloesen(aliasKarte, z.personAlias);
      if (!aliasAufgeloest) {
        fehler.push({ code: "ALIAS_UNBEKANNT", shiftId, detail: "Alias ist nicht in der Alias-Karte enthalten." });
        continue;
      }
      if (personId && personId !== aliasAufgeloest) {
        fehler.push({ code: "ALIAS_ID_ABWEICHUNG", shiftId, personId, detail: "Alias und interne Personen-ID widersprechen sich." });
        continue;
      }
      personId = aliasAufgeloest;
    }

    if (!personId) {
      fehler.push({ code: "ID_PFLICHT", shiftId, detail: "Verbindliche interne Personen-ID oder gültiger Alias fehlt." });
      continue;
    }
    if (fremdMandantIds.has(personId)) {
      fehler.push({ code: "MANDANT_VERLETZUNG", shiftId, personId, detail: "Person gehört zu einem anderen Mandanten." });
      continue;
    }
    const person = personenIndex.get(personId);
    if (!person) {
      fehler.push({ code: "PERSON_UNBEKANNT", shiftId, personId, detail: "Halluzinierte oder unbekannte Personen-ID." });
      continue;
    }

    if (z.klarname !== undefined && z.klarname !== null) {
      if (typeof z.klarname !== "string" || normName(z.klarname) !== normName(person.klarname)) {
        fehler.push({ code: "NAME_ID_ABWEICHUNG", shiftId, personId, detail: "Angegebenener Klarname stimmt nicht mit der internen ID überein." });
        continue;
      }
    }

    if (erlaubteSollPaare !== null) {
      const erlaubtFuerSchicht = erlaubteSollPaare.get(shiftId);
      if (!erlaubtFuerSchicht || !erlaubtFuerSchicht.has(personId)) {
        fehler.push({ code: "HOMONYM_ODER_SOLL_ABWEICHUNG", shiftId, personId, detail: "Zugewiesene interne ID weicht von der zulässigen Soll-Menge ab." });
        continue;
      }
    }

    const paarKey = `${shiftId}\u0000${personId}`;
    if (gesehenePaare.has(paarKey)) {
      fehler.push({ code: "DOPPELZUORDNUNG", shiftId, personId, detail: "Person ist dieser Schicht bereits zugeordnet." });
      continue;
    }
    gesehenePaare.add(paarKey);

    if (schicht.einheitId && person.einheitId && person.einheitId !== schicht.einheitId) {
      const imPool = person.springer && person.poolEinheiten.has(schicht.einheitId);
      if (!imPool) {
        fehler.push({ code: "STANDORT_VERLETZUNG", shiftId, personId, detail: "Person gehört nicht zur Einheit/zum Standort der Schicht." });
      }
    }
    if (schicht.objektId && person.objektId && person.objektId !== schicht.objektId) {
      const imPool = person.springer && (schicht.einheitId ? person.poolEinheiten.has(schicht.einheitId) : person.poolEinheiten.has(schicht.objektId));
      if (!imPool) {
        fehler.push({ code: "OBJEKT_VERLETZUNG", shiftId, personId, detail: "Person ist diesem Objekt nicht zugeordnet." });
      }
    }

    for (const q of schicht.pflichtQualifikationen) {
      if (!person.qualifikationen.has(q)) {
        fehler.push({ code: "QUALIFIKATION_FEHLT", shiftId, personId, detail: `Pflichtqualifikation fehlt: ${q}` });
      }
    }

    const ausschlussKandidaten = [
      schicht.id,
      schicht.einheitId ? `einheit:${schicht.einheitId}` : null,
      schicht.objektId ? `objekt:${schicht.objektId}` : null,
      `datum:${schicht.datum}`,
      schicht.istNacht ? "nacht" : null,
    ].filter(Boolean);
    if (ausschlussKandidaten.some((tag) => person.ausschluesse.has(tag))) {
      fehler.push({ code: "AUSSCHLUSS_AKTIV", shiftId, personId, detail: "Ausdrücklicher Ausschluss für Schicht, Standort, Tag oder Nachtdienst." });
    }

    const abws = abwJePerson.get(personId) || [];
    for (const abw of abws) {
      if (ueberlappt(schicht, abw)) {
        fehler.push({ code: "ABWESENHEIT_UEBERLAPPUNG", shiftId, personId, detail: "Schicht überschneidet sich mit einer hinterlegten Abwesenheit." });
        break;
      }
    }

    const eigeneSchichten = [
      ...(bestehendeSchichtenJePerson.get(personId) || []).filter((e) => e.shiftId !== shiftId),
      ...(geplanteSchichtenJePerson.get(personId) || []),
    ];
    for (const exist of eigeneSchichten) {
      if (ueberlappt(schicht, exist)) {
        fehler.push({ code: "DOPPELSCHICHT", shiftId, personId, detail: `Überschneidung mit Schicht ${exist.shiftId}.` });
      } else {
        const luecke = ruhezeitLueckeMin(schicht, exist);
        const frueher = schicht.endMs <= exist.startMs ? schicht : exist;
        const frueherTag = berlinKalenderTag(frueher.startMs);
        const istJugend = person.jugendlich === true || istMinderjaehrigAm(person, frueherTag);
        const effektivMin = istJugend ? Math.max(minRuhezeitMin, JUGEND_MIN_RUHEZEIT_MIN) : minRuhezeitMin;
        if (luecke < effektivMin) {
          fehler.push({
            code: "RUHEZEIT_VERSTOSS",
            shiftId,
            personId,
            detail: istJugend
              ? `Ruhezeit ${Math.round(luecke)} min < ${effektivMin} min (JArbSchG § 13).`
              : `Ruhezeit ${Math.round(luecke)} min < ${effektivMin} min (ArbZG § 5).`,
          });
        }
      }
    }

    if (person.maxNachtfolgen !== null && schicht.istNacht) {
      const nachtTage = new Set([schicht.datum]);
      for (const e of eigeneSchichten) if (e.istNacht) nachtTage.add(e.datum);
      const tagMs = Date.parse(`${schicht.datum}T00:00:00Z`);
      let kette = 1;
      for (let d = 1; d <= 14; d += 1) {
        if (nachtTage.has(new Date(tagMs - d * 86_400_000).toISOString().slice(0, 10))) kette += 1;
        else break;
      }
      for (let d = 1; d <= 14; d += 1) {
        if (nachtTage.has(new Date(tagMs + d * 86_400_000).toISOString().slice(0, 10))) kette += 1;
        else break;
      }
      if (kette > person.maxNachtfolgen) {
        fehler.push({ code: "NACHTFOLGE_VERSTOSS", shiftId, personId, detail: `Nachtschichtfolge ${kette} > ${person.maxNachtfolgen}.` });
      }
    }

    if (!geplanteSchichtenJePerson.has(personId)) geplanteSchichtenJePerson.set(personId, []);
    geplanteSchichtenJePerson.get(personId).push({
      shiftId, startMs: schicht.startMs, endMs: schicht.endMs, istNacht: schicht.istNacht, datum: schicht.datum,
    });

    geprueft.push(Object.freeze({
      shiftId,
      personId,
      klarname: person.klarname,
      raum: kontext.raum,
      betriebId: kontext.betriebId,
      ...(aliasAufgeloest ? { personAlias: z.personAlias } : {}),
    }));
  }

  return Object.freeze({
    ok: fehler.length === 0,
    fehler: Object.freeze(fehler.map((f) => Object.freeze(f))),
    gepruefteZuordnungen: fehler.length === 0 ? Object.freeze(geprueft) : Object.freeze([]),
    nurVorschlag: true,
    entscheidungsrecht: "mensch",
  });
}

/**
 * Prüft die deterministische Rückübersetzung von Aliasen zu internen IDs und Klarnamen (Variante B/C).
 * @param {{
 *   aliasKarte: any,
 *   ausgabeText?: string,
 *   zuordnungen?: Array<{ personAlias?: string, personId?: string, klarname?: string }>,
 *   personen: Array<{ id: string, klarname: string, raum: string, betriebId: string }>,
 *   kontext: { raum: string, betriebId: string },
 * }} eingabe
 */
export function rueckzuordnungPruefen(eingabe) {
  if (!istEinfachesObjekt(eingabe) || !istEinfachesObjekt(eingabe.kontext) || !Array.isArray(eingabe.personen)) {
    return Object.freeze({ ok: false, aufgeloest: Object.freeze([]), unbekannteAliase: Object.freeze([]), abweichungen: Object.freeze(["EINGABE_UNGUELTIG"]) });
  }
  const { aliasKarte, ausgabeText = "", zuordnungen = [], personen, kontext } = eingabe;
  const pIndex = new Map();
  for (const p of personen) {
    if (p && p.raum === kontext.raum && p.betriebId === kontext.betriebId && typeof p.id === "string") {
      pIndex.set(p.id, typeof p.klarname === "string" ? p.klarname.normalize("NFC").trim() : "");
    }
  }
  const unbekannteAliase = [];
  const abweichungen = [];
  const aufgeloest = [];

  if (typeof ausgabeText === "string" && ausgabeText.length > 0) {
    for (const m of ausgabeText.matchAll(ALIAS_IM_TEXT_RE)) {
      const token = m[0];
      if (!token.startsWith("P_")) continue;
      const id = aliasAusKarteAufloesen(aliasKarte, token);
      if (!id || !pIndex.has(id)) {
        unbekannteAliase.push(token);
      } else {
        aufgeloest.push(Object.freeze({ alias: token, personId: id, klarname: pIndex.get(id) }));
      }
    }
  }

  for (const z of Array.isArray(zuordnungen) ? zuordnungen : []) {
    if (!istEinfachesObjekt(z) || !z.personAlias) continue;
    const id = aliasAusKarteAufloesen(aliasKarte, z.personAlias);
    if (!id || !pIndex.has(id)) {
      unbekannteAliase.push(String(z.personAlias));
      continue;
    }
    if (z.personId !== undefined && z.personId !== id) abweichungen.push(`ID_MISMATCH:${z.personAlias}`);
    if (z.klarname !== undefined && normName(z.klarname) !== normName(pIndex.get(id))) abweichungen.push(`NAME_MISMATCH:${z.personAlias}`);
  }

  const ok = unbekannteAliase.length === 0 && abweichungen.length === 0;
  return Object.freeze({
    ok,
    aufgeloest: Object.freeze(aufgeloest),
    unbekannteAliase: Object.freeze([...new Set(unbekannteAliase)]),
    abweichungen: Object.freeze(abweichungen),
  });
}

const KN_GESUNDHEIT_RE = /\b(?:diagnose|icd[-\s]?10|arbeitsunf[äa]hig\w*|krank(?:heit|meldung|geschrieben|heits\w*)?|erkrankung\w*|fehlzeit\w*|attest|schwanger\w*|mutterschutz|muschg|besch[äa]ftigungsverbot|schwerbehind\w*|gdb|chemotherap\w*|depression\w*|grippe|r[üu]ckenschmerz\w*|reha|kur)\b/i;
const KN_DIENST_GESUNDHEIT_RE = /(?<![\p{L}])(?:dienst|schicht|dienstart|k[üu]rzel)\s*[:=-]?\s*(?:k|kk|kg|kr|krk|kzh|kkind|kindk|kgg|au|aub|bv|ms|mu|muschg|reha|kur|bem|att|wied)\b/iu;
const KN_DRITTE_RE = /(?:^|[^\p{L}])(?:Herrn?|Frau|Hr\.|Fr\.|Dr\.|Prof\.|Bewohner(?:in)?|Patient(?:in)?|Klient(?:in)?|Angehörige[rn]?)\s+(?:Dr\.\s+)?[A-ZÄÖÜ][\p{L}'’-]+/u;
const KN_FACHWOERTER = new Set([
  "aus", "bei", "bis", "das", "dem", "den", "der", "des", "die", "ein", "eine", "einem", "einen", "einer", "eines",
  "es", "für", "fuer", "im", "in", "laut", "mit", "nach", "ohne", "pro", "über", "ueber", "um", "und", "oder",
  "von", "vom", "vor", "zu", "zum", "zur", "am", "an", "auf", "als", "ab", "alle", "kein", "keine", "nicht",
  "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag",
  "januar", "februar", "märz", "maerz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember",
  "tag", "tage", "woche", "wochen", "monat", "monate", "jahr", "jahre", "stunde", "stunden", "minute", "minuten",
  "dienst", "dienste", "früh", "frueh", "spät", "spaet", "nacht", "frühdienst", "spätdienst", "nachtdienst",
  "schicht", "schichten", "frühschicht", "spätschicht", "nachtschicht", "plan", "vorschlag", "entwurf", "hinweis",
  "ergebnis", "zusammenfassung", "fakten", "regel", "vorgabe", "ruhezeit", "besetzung", "bereich", "wohnbereich",
  "einheit", "station", "team", "pool", "springer", "pflege", "pflegefachkraft", "hilfskraft",
  "person", "personen", "mitarbeiter", "mitarbeitende", "leitung", "planung", "ersatz", "kandidat", "vertretung",
  "betroffen", "statt", "durch", "arbzg", "tvöd", "tvoed", "urlaub", "frei", "soll", "ist", "abwesend",
]);
const KN_KONTEXT_WOERTER = new Set(["person", "mitarbeiter", "mitarbeiterin", "kandidat", "kandidatin", "ersatz", "ersatzperson", "vertretung", "statt", "für", "fuer", "bei", "durch"]);
const KN_WORT_RE = /\p{L}[\p{L}'’-]*/gu;
const KN_GROSS_RE = /^[\p{Lu}]/u;

function knUnbekannterNameInText(text, erlaubteNamen) {
  if (typeof text !== "string" || !text.trim()) return false;
  if (KN_DRITTE_RE.test(text)) return true;
  const spans = [...erlaubteNamen].map((l) => l.split(" ").filter(Boolean)).filter((sp) => sp.length > 0).sort((a, b) => b.length - a.length);
  const tokens = [];
  for (const m of text.matchAll(KN_WORT_RE)) {
    tokens.push({ wort: m[0], klein: m[0].toLocaleLowerCase("de-DE"), gross: KN_GROSS_RE.test(m[0]) && m[0].length >= 2, start: m.index, ende: m.index + m[0].length });
  }
  const nurPlatz = (a, b) => /^[ \t]+$/.test(text.slice(a.ende, b.start));
  const spanPasst = (i) => {
    for (const sp of spans) {
      if (i + sp.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < sp.length; j += 1) {
        if (tokens[i + j].klein !== sp[j] || (j > 0 && !nurPlatz(tokens[i + j - 1], tokens[i + j]))) { ok = false; break; }
      }
      if (ok) return sp.length;
    }
    return 0;
  };
  let i = 0;
  while (i < tokens.length) {
    const len = spanPasst(i);
    if (len > 0) {
      const nach = tokens[i + len];
      const naechst = tokens[i + len + 1];
      if (nach && naechst && (nach.klein === "und" || nach.klein === "oder") && naechst.gross && nurPlatz(tokens[i + len - 1], nach) && nurPlatz(nach, naechst)) {
        if (spanPasst(i + len + 1) === 0 && !KN_FACHWOERTER.has(naechst.klein)) return true;
      }
      i += len;
      continue;
    }
    const tok = tokens[i];
    const nachTok = tokens[i + 1];
    if (nachTok && KN_KONTEXT_WOERTER.has(tok.klein) && nachTok.gross && /^[ \t:=-]+$/.test(text.slice(tok.ende, nachTok.start))) {
      if (spanPasst(i + 1) === 0 && !KN_FACHWOERTER.has(nachTok.klein) && !erlaubteNamen.has(nachTok.klein)) return true;
    }
    if (tok.klein === "betroffen" && nachTok && nachTok.klein === "ist" && tokens[i + 2] && tokens[i + 2].gross
      && nurPlatz(tok, nachTok) && nurPlatz(nachTok, tokens[i + 2])) {
      if (spanPasst(i + 2) === 0 && !KN_FACHWOERTER.has(tokens[i + 2].klein) && !erlaubteNamen.has(tokens[i + 2].klein)) return true;
    }
    if (tok.gross && nachTok && nachTok.gross && nurPlatz(tok, nachTok)) {
      if (!KN_FACHWOERTER.has(tok.klein) && !KN_FACHWOERTER.has(nachTok.klein)) return true;
    }
    i += 1;
  }
  return false;
}

/**
 * Deterministische Prüfung einer Modellantwort im Klarnamen-Modus (KN-1, fail closed):
 * - Personenbezug ausschließlich über interne `id`-Referenzen in `(raum, betriebId)`
 * - Keine synthetischen Alias-Kennungen (`P_/E_/O_/D_`)
 * - Keine Namensnennung ohne exakten Bestandstreffer in `personen`/`einheiten`
 * - Keine Gesundheitsdaten oder Krankheits-Dienstartkürzel
 *
 * @param {{
 *   kontext: { raum: string, betriebId: string },
 *   personen: Array<{ id: string, klarname: string, raum: string, betriebId: string }>,
 *   einheiten?: Array<{ id?: string, name: string }>,
 *   ausgabeText?: string,
 *   bausteine?: Array<Record<string, any>>,
 *   zuordnungen?: Array<{ personId?: string, personAlias?: string, klarname?: string, raum?: string, betriebId?: string }>,
 * }} eingabe
 */
export function klarnamenAntwortPruefen(eingabe) {
  const fehler = [];
  const gepruefteZuordnungen = [];
  const fertig = () => Object.freeze({
    ok: fehler.length === 0,
    fehler: Object.freeze(fehler.map((f) => Object.freeze(f))),
    gepruefteZuordnungen: fehler.length === 0 ? Object.freeze(gepruefteZuordnungen) : Object.freeze([]),
    nurVorschlag: true,
    entscheidungsrecht: "mensch",
  });
  if (!istEinfachesObjekt(eingabe) || hatVerboteneSchluessel(eingabe)
    || !istEinfachesObjekt(eingabe.kontext) || hatVerboteneSchluessel(eingabe.kontext)
    || typeof eingabe.kontext.raum !== "string" || !MANDANT_RE.test(eingabe.kontext.raum)
    || typeof eingabe.kontext.betriebId !== "string" || !MANDANT_RE.test(eingabe.kontext.betriebId)
    || !Array.isArray(eingabe.personen)) {
    fehler.push({ code: "EINGABE_UNGUELTIG", detail: "Eingabe oder Mandantenkontext ungültig." });
    return fertig();
  }
  const { kontext, personen, einheiten = [], ausgabeText = "", bausteine = [], zuordnungen = [] } = eingabe;
  const pIndex = new Map();
  const fremdIds = new Set();
  const erlaubteNamen = new Set();
  for (const p of personen) {
    if (!istEinfachesObjekt(p) || hatVerboteneSchluessel(p) || typeof p.id !== "string" || !INTERNE_ID_RE.test(p.id)
      || typeof p.raum !== "string" || !MANDANT_RE.test(p.raum) || typeof p.betriebId !== "string" || !MANDANT_RE.test(p.betriebId)) {
      fehler.push({ code: "PERSONENLISTE_UNGUELTIG", detail: "Autoritativer Personendatensatz ungültig." });
      return fertig();
    }
    if (p.raum !== kontext.raum || p.betriebId !== kontext.betriebId) {
      fremdIds.add(p.id);
      continue;
    }
    if (pIndex.has(p.id)) {
      fehler.push({ code: "PERSON_ID_DOPPELT", detail: "Interne Personen-ID ist doppelt vergeben." });
      return fertig();
    }
    const name = typeof p.klarname === "string" ? p.klarname.normalize("NFC").replace(/\s+/g, " ").trim() : "";
    if (name) erlaubteNamen.add(normName(name));
    pIndex.set(p.id, { id: p.id, klarname: name, raum: p.raum, betriebId: p.betriebId });
  }
  if (Array.isArray(einheiten)) {
    for (const e of einheiten) {
      if (istEinfachesObjekt(e) && typeof e.name === "string" && e.name.trim()) {
        erlaubteNamen.add(normName(e.name));
      }
    }
  }
  for (const z of Array.isArray(zuordnungen) ? zuordnungen : []) {
    if (!istEinfachesObjekt(z) || hatVerboteneSchluessel(z)) {
      fehler.push({ code: "ZUORDNUNG_UNGUELTIG", detail: "Zuordnung ist kein einfaches Objekt." });
      continue;
    }
    if (z.personAlias !== undefined && z.personAlias !== null) {
      fehler.push({ code: "SYNTHETISCHER_ALIAS_VERBOTEN", detail: "Synthetische Alias-Kennungen sind im Klarnamen-Modus unzulässig." });
      continue;
    }
    if (z.raum !== undefined && z.raum !== kontext.raum) {
      fehler.push({ code: "MANDANT_VERLETZUNG", detail: "Fremder Raum in der Zuordnung." });
      continue;
    }
    if (z.betriebId !== undefined && z.betriebId !== kontext.betriebId) {
      fehler.push({ code: "MANDANT_VERLETZUNG", detail: "Fremder Betrieb in der Zuordnung." });
      continue;
    }
    if (typeof z.personId !== "string" || !INTERNE_ID_RE.test(z.personId)) {
      fehler.push({ code: "ID_PFLICHT", detail: "Interne Personen-ID fehlt." });
      continue;
    }
    if (fremdIds.has(z.personId)) {
      fehler.push({ code: "MANDANT_VERLETZUNG", detail: "Person gehört zu einem anderen Mandanten." });
      continue;
    }
    const person = pIndex.get(z.personId);
    if (!person) {
      fehler.push({ code: "PERSON_UNBEKANNT", detail: "Unbekannte Personen-ID." });
      continue;
    }
    if (z.klarname !== undefined && z.klarname !== null
      && (typeof z.klarname !== "string" || normName(z.klarname) !== normName(person.klarname))) {
      fehler.push({ code: "NAME_ID_ABWEICHUNG", detail: "Angegebenener Klarname stimmt nicht mit der internen ID überein." });
      continue;
    }
    gepruefteZuordnungen.push(Object.freeze({ personId: person.id, klarname: person.klarname, raum: kontext.raum, betriebId: kontext.betriebId }));
  }
  const texteZuPruefen = [];
  if (typeof ausgabeText === "string" && ausgabeText.length > 0) texteZuPruefen.push(ausgabeText);
  if (Array.isArray(bausteine)) {
    for (const b of bausteine) {
      if (!istEinfachesObjekt(b) || !Array.isArray(b.parameter)) continue;
      for (const prm of b.parameter) {
        if (istEinfachesObjekt(prm) && typeof prm.wert === "string") texteZuPruefen.push(prm.wert);
      }
    }
  }
  for (const t of texteZuPruefen) {
    if (ALIAS_IM_TEXT_RE.test(t)) {
      ALIAS_IM_TEXT_RE.lastIndex = 0;
      fehler.push({ code: "SYNTHETISCHER_ALIAS_VERBOTEN", detail: "Synthetischer Alias in der Antwort unzulässig." });
    }
    ALIAS_IM_TEXT_RE.lastIndex = 0;
    if (KN_GESUNDHEIT_RE.test(t) || KN_DIENST_GESUNDHEIT_RE.test(t)) {
      fehler.push({ code: "GESUNDHEIT_GESPERRT", detail: "Gesundheitsbezug in der Antwort unzulässig." });
    }
    if (knUnbekannterNameInText(t, erlaubteNamen)) {
      fehler.push({ code: "UNBEKANNTER_NAME", detail: "Antwort enthält einen Namen ohne exakten Bestandstreffer." });
    }
  }
  return fertig();
}
