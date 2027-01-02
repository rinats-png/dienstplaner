/* ==========================================================================
   SOFORTÄNDERUNG — Serverweg (WP-23 Option C, P18-8a, E-2 a)

   docs/acc45/P18-SCHNITT.md (P18-8); Entscheidungsvorlage 2.4–2.6, E-2 (a) entschieden 2026-11-29:
   Menschliche Sofortänderungen an veröffentlichten künftigen Tagen (Ersatz, Tausch, Vergabe, Einzeländerung der Planung)
   wirken direkt — als neue Version `sofortaenderung` mit eigener Mitteilung an die Betroffenen. P18-8b (Koordinator
   2026-12-03): auch HEUTE (Krank-Ersatz am selben Tag, laufende Schicht); Tage vor heute gehen über den PUT. Die Version vergibt nur
   der Server, deshalb dieser Weg.
   POST /api/plan-sofort { ym, basisVersion, zellen: [{ person, tag, wert }], bestaetigungen?, tausch? }
   - tausch: true (bestätigter freiwilliger Tausch): die Änderungshistorie entsteht im selben Schreiben.
   - wert: Dienstart des Betriebs oder "-" setzt die Abweichung; null entfernt sie (die Schichtfolge greift).
   - Nur heute und künftige Tage eines Monats mit Version, nie abgeschlossen; Basisversion = aktuelle Version.
   - Rechte wie die Planbearbeitung (plan-entwurf.mjs umfangDer: plan.edit.all voll, Schichtverantwortung nur Personen
     ihrer Einheit am Tag und sich selbst); `von` = aktive Person der Sitzung im Betrieb (Review W6b I-1). Aufgelöst wird
     nur auf dem frisch gelesenen vollen Stand unter der Raumsperre (I-3).
   - Fachprüfung verbindlich, derselbe Weg wie Veröffentlichen und PUT (plan-veroeffentlichen.mjs fachlich): sperrend →
     409 befund-sperrt; warnend → nur mit Bestätigungen im Rumpf, sonst 409 bestaetigung-noetig.
   - Im selben Schreiben: neue `abweichungen`, Version + Verlauf (art sofortaenderung), freigaben[ym] gespiegelt,
     Mitteilungen (plan-mitteilungen.mjs, quelle sofortaenderung; abwesende Tage ausgelassen). Abbild der Version vorher,
     ein neu angelegtes geht wieder, wenn das Schreiben scheitert.
   - Entwürfe bleiben unberührt: eine Entwurfszelle desselben Tages trägt ihre alte `basis` und wird beim Veröffentlichen
     zum Konflikt (2.5) — die Planung entscheidet.
   - Antwort und Spur nur Zahlen; die Kennungen der Mitteilungen gehen als `zustellen` an den Aufrufer (daten.mjs stellt zu).

   Dunkel: Ohne ENTWURFSMODELL_AN === true antwortet die Aktion entwurfsmodell-aus, ohne zu lesen; daten.mjs leitet den
   Pfad dann gar nicht hierher. Der Schalter-Parameter ist nur für Prüfungen.
   ========================================================================== */
import { randomUUID } from "node:crypto";
import { REGELSTAND, between } from "./regelwerk.mjs";
import { HERKUNFT_TAUSCH } from "./aenderungsherkunft.mjs";
import { ENTWURFSMODELL_AN, verlaufBegrenzen, dienstzeitenFuerVersion, betriebMarkiert, laeuftNochVomVortag, aufgeloesterMonat, planInhaltHash, planDifferenz,
  pruefeEntwurfsmodell } from "./entwurfsmodell.mjs";
import { umfangDer, aktivePerson } from "./plan-entwurf.mjs";
import { fachlich, eigenerBetrieb, abbildSchluessel } from "./plan-veroeffentlichen.mjs";
import { veroeffentlichungsMitteilungen, mitteilungenAnhaengen } from "./plan-mitteilungen.mjs";
import { SCHREIBEN_EINHEIT, schichtBereich, planMitteilungStufe, darfPlanFreigeben } from "./rechte.mjs";
import { alsVorlaeufig, servermitteilung } from "./mitteilungen.mjs";
import { vorlaeufigAufgaben } from "./plan-vorlaeufig.mjs";
import { BESTAETIGUNGEN_JE_SPEICHERN } from "./bestaetigungen.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { angeboteVerfallen } from "./einsatzangebot.mjs";
import { zuordnungenBereinigen } from "./einsatz-waisen.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { personDerSitzung } from "./platzhalter.mjs";
import { platzhalterPersonen } from "./zugangsinventur.mjs";

/** Codes und ihr Status. */
export const SOFORT_STATUS = Object.freeze({
  "keine-berechtigung": 403, "benutzerkennung-fehlt": 409, "anfrage-ungueltig": 400, "entwurfsmodell-aus": 409,
  "betrieb-unbekannt": 404, "monat-abgeschlossen": 409, "vergangen": 409, "keine-version": 409,
  "veroeffentlichung-geaendert": 409, "keine-aenderung": 409, "entwurf-unstimmig": 409, "konflikt": 409,
  "bestand-grenze": 422, "schreiben-fehlgeschlagen": 503, "schreiben-unklar": 500,
  "befund-sperrt": 409, "bestaetigung-noetig": 409, "bestaetigung-ungueltig": 422, "pruefung-zu-lang": 503,
});
/** Höchstens so viele Zellen je Sofortänderung (Ersatz, Tausch, Vergabe: wenige Tage). */
export const SOFORT_ZELLEN_JE_ANFRAGE = 1000;   // Review W10 L-18: gestern und heute eines Monats in einem Stück

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const RUMPF_FELDER = ["ym", "basisVersion", "zellen", "bestaetigungen", "tausch", "tauschAnfrageId", "interessentId"];
const ZELLE_FELDER = ["person", "tag", "wert"];
const nein = (code, mehr = {}) => ({ status: SOFORT_STATUS[code], daten: { ok: false, code, ...mehr } });
const vortag = (d) => new Date(Date.parse(`${d}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

function rumpfOk(r) {
  if (!istObjekt(r) || !Object.keys(r).every((k) => RUMPF_FELDER.includes(k))) return false;
  if (typeof r.ym !== "string" || !MONAT.test(r.ym)) return false;
  if (!Number.isInteger(r.basisVersion) || r.basisVersion < 1) return false;
  if (r.bestaetigungen !== undefined && !(Array.isArray(r.bestaetigungen) && r.bestaetigungen.length <= BESTAETIGUNGEN_JE_SPEICHERN)) return false;
  if (r.tausch !== undefined && r.tausch !== true) return false;
  const hatTauschId = r.tauschAnfrageId !== undefined || r.interessentId !== undefined;
  if (hatTauschId && (r.tausch !== true || typeof r.tauschAnfrageId !== "string" || !KENNUNG.test(r.tauschAnfrageId)
    || typeof r.interessentId !== "string" || !KENNUNG.test(r.interessentId))) return false;
  if (!Array.isArray(r.zellen) || r.zellen.length < 1 || r.zellen.length > SOFORT_ZELLEN_JE_ANFRAGE) return false;
  return r.zellen.every((z) => istObjekt(z) && Object.keys(z).every((k) => ZELLE_FELDER.includes(k))
    && typeof z.person === "string" && KENNUNG.test(z.person) && typeof z.tag === "string" && TAG.test(z.tag)
    && (z.wert === null || typeof z.wert === "string"));
}

/** Rechnung (rein) auf dem vollen Stand: { absage } oder { mandant, ym, version, diff, neueIds }. */
function berechnen(m, r, { sitzung, heute, am, jetzt, ohne = null }, an) {
  if (an !== true) return { absage: nein("entwurfsmodell-aus") };
  const umfang = umfangDer(sitzung);
  if (!umfang) return { absage: nein("keine-berechtigung") };
  if (!istObjekt(m)) return { absage: nein("betrieb-unbekannt") };
  const ich = aktivePerson(m, personDerSitzung(sitzung), heute);   // B-3: Platzhalter = keine Person
  if (!ich) return { absage: nein("benutzerkennung-fehlt") };
  if (!rumpfOk(r)) return { absage: nein("anfrage-ungueltig") };
  if (!betriebMarkiert(m)) return { absage: nein("entwurfsmodell-aus") };
  const ym = r.ym;
  if (monatAbgeschlossen(m, ym)) return { absage: nein("monat-abgeschlossen") };
  const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
  const version = v && Number.isInteger(v.version) ? v.version : 0;
  if (version < 1) return { absage: nein("keine-version") };
  if (r.basisVersion !== version) return { absage: nein("veroeffentlichung-geaendert") };
  if (pruefeEntwurfsmodell(m)) return { absage: nein("entwurf-unstimmig") };
  /* Bereichsprüfung vor Existenzprüfung (wie plan-entwurf.mjs, Review W13 L-3): verhindert Existenzorakel über 400 vs. 403. */
  const imBereich = umfang === SCHREIBEN_EINHEIT ? schichtBereich(m, sitzung) : null;
  if (imBereich) {
    for (const z of r.zellen) {
      if (!imBereich(z.person, z.tag)) return { absage: nein("keine-berechtigung") };
    }
  }
  /* E-13: verbindlich mitteilen nur mit Planfreigaberecht (rechte.mjs planMitteilungStufe, dieselbe Quelle wie der PUT). */
  return sofortKern(m, { ym, v, version, zellen: r.zellen, ich, rolle: sitzung.rolle, heute, am, jetzt,
    stufe: planMitteilungStufe(m, sitzung), ohne });
}

/**
 * Kern der Sofortänderung (rein, auch POST /api/einsatz-zusagen): die Zellen auf dem vollen Stand anwenden, neue Version
 * `sofortaenderung` mit Verlauf, Spiegel und Mitteilungen. Rechte prüft der Aufrufer. { absage } oder
 * { mandant, ym, version, inhalt, nachher, diff, neueIds }.
 * E-13 (W22): `stufe` aus rechte.mjs planMitteilungStufe. Nur "verbindlich" ergibt `planGeaendert` mit Plandetails;
 * sonst (auch ohne Angabe, fail-closed) `planVorlaeufig` (alsVorlaeufig) und je Mitteilung eine Bestätigungsaufgabe für
 * die Personen mit Planfreigaberecht (plan-vorlaeufig.mjs), mit dem ursprünglichen Inhalt nur für sie.
 * @param {any} m @param {{ ym: string, v: any, version: number, zellen: any[], ich: any, rolle: any, heute: string, am: string, jetzt?: Date,
 *   stufe?: "verbindlich"|"vorlaeufig"|null, ohne?: Set<string>|null }} a
 * B-3 Nachtrag: `ohne` — Platzhalterpersonen (zugangsinventur.mjs platzhalterPersonen) bekommen keine Aufgabe.
 */
export function sofortKern(m, { ym, v, version, zellen, ich, rolle, heute, am, jetzt, stufe = "vorlaeufig", ohne = null }) {
  const vorher = aufgeloesterMonat(m, ym);
  const dienste = new Set((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter((d) => istObjekt(d) && typeof d.id === "string").map((d) => d.id));
  const personen = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const abweichungen = { ...(istObjekt(m.abweichungen) ? m.abweichungen : {}) };
  let ab = heute;   // frühester betroffener Tag: heute, oder gestern mit laufender Nacht (M-3)
  for (const z of zellen) {
    if (!z.tag.startsWith(`${ym}-`)) return { absage: nein("anfrage-ungueltig") };
    const k = `${z.person}|${z.tag}`;
    /* Review W10 M-3: gestern nur, solange der alte oder neue Dienst über Mitternacht noch läuft (genaue Dienstzeit). */
    if (z.tag < heute && !(jetzt && (laeuftNochVomVortag(m, vorher[k], z.tag, jetzt) || laeuftNochVomVortag(m, z.wert, z.tag, jetzt))))
      return { absage: nein("vergangen") };
    if (z.tag < ab) ab = z.tag;
    const p = personen.get(z.person);
    if (!p || p.anonym === true || typeof vorher[k] !== "string") return { absage: nein("anfrage-ungueltig") };
    if (!(z.wert === null || z.wert === "-" || (z.wert !== "" && dienste.has(z.wert)))) return { absage: nein("anfrage-ungueltig") };
    if (z.wert === null) delete abweichungen[k];
    else abweichungen[k] = z.wert;
  }
  /* L-24: offene Einsatzangebote zu geänderten Zellen verfallen im selben Schreiben. */
  /* Entfällt der Dienst einer Person, entfällt ihre Tageszuordnung (einsatzbereiche) im selben Schreiben (einsatz-waisen.mjs). */
  const geaendert = zuordnungenBereinigen(m, angeboteVerfallen(m, { ...m, abweichungen })).mandant;
  const nachher = aufgeloesterMonat(geaendert, ym);
  const diff = planDifferenz(vorher, nachher, { nachTag: vortag(ab) });   // heute zählt (8b), laufende Nacht von gestern (M-3)
  if (!diff.length) return { absage: nein("keine-aenderung") };

  const neu = version + 1;
  const inhalt = planInhaltHash(nachher);
  const roh = veroeffentlichungsMitteilungen(m, { ym, version: neu, diff, nachher, heute, am, von: ich.id, erste: false,
    quelleArt: "sofortaenderung", abTag: ab });
  const verbindlich = stufe === "verbindlich";
  const mitteilungen = verbindlich ? roh : roh.map(alsVorlaeufig);
  const verlauf = verlaufBegrenzen([...(Array.isArray(v.verlauf) ? v.verlauf : []),
    { version: neu, art: "sofortaenderung", am, von: ich.id, inhalt, geaendert: diff.length, empfaenger: mitteilungen.length }]);
  let mandant = {
    ...mitteilungenAnhaengen(geaendert, mitteilungen),
    veroeffentlichung: { ...m.veroeffentlichung,
      [ym]: { version: neu, inhalt, am, von: ich.id, rolle, art: "sofortaenderung", dienstzeiten: dienstzeitenFuerVersion(m, v), verlauf } },
    freigaben: { ...(istObjekt(m.freigaben) ? m.freigaben : {}), [ym]: { stand: neu, zeit: am, durch: null } },
  };
  if (!verbindlich && roh.length) {
    /* Der Tag der Aufgabe: der früheste geänderte Tag der Person (für Anzeige und Entwurfsregel; der Monat ist gespiegelt). */
    const ersterTag = (pid) => diff.filter((d) => String(d.person) === String(pid) && d.tag >= ab).map((d) => d.tag).sort()[0];
    const originale = roh.map((n) => ({ id: String(n.id), personId: n.personId, titel: n.titel, text: n.text, tag: ersterTag(n.personId) }));
    /* B-3 Nachtrag: keine Aufgabe an Platzhalterpersonen (`ohne`). */
    mandant = vorlaeufigAufgaben(m, mandant, originale, ich.id, { darfFreigeben: darfPlanFreigeben, heute, jetzt: jetzt || new Date(am), ohne });
  }
  return { mandant, ym, version: neu, inhalt, vorher, nachher, diff, neueIds: mitteilungen.map((n) => n.id) };
}

/**
 * Schreiben einer Sofortänderung unter der Raumsperre (auch einsatz-zusagen.mjs): Abbild der Version, dann der Bestand mit
 * erwartetem Stand. null bei Erfolg, sonst die Absage.
 */
export async function sofortSchreiben({ store, sitzung, raum, mit, m, neuM, b, am, durch }) {
  if (pruefeEntwurfsmodell(neuM)) return nein("entwurf-unstimmig");
  const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
  if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return nein("bestand-grenze");
  /* Abbild wie beim Veröffentlichen: nach allen Prüfungen, vor dem Bestand, inhaltsadressiert. */
  const schluessel = abbildSchluessel(raum, String(m.id), b.ym, b.inhalt);
  let neuAngelegt = false;
  try {
    const da = await store.getMetadata(schluessel);
    if (!da) {
      await store.setJSON(schluessel, { mandantId: String(m.id), ym: b.ym, version: b.version, inhalt: b.inhalt, plan: b.nachher });
      neuAngelegt = true;
    }
  } catch {
    return nein("schreiben-fehlgeschlagen");
  }
  const abbildWeg = async () => { if (neuAngelegt) await store.delete(schluessel).catch(() => {}); };
  try {
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch });
    if (!erg.ok) { await abbildWeg(); return nein("konflikt"); }
  } catch {
    try {
      const nach = eigenerBetrieb(await bestandLesenStreng(store, sitzung.bestand), sitzung);
      const x = nach && istObjekt(nach.veroeffentlichung) ? nach.veroeffentlichung[b.ym] : null;
      if (!(istObjekt(x) && x.version === b.version && x.inhalt === b.inhalt && x.am === am)) { await abbildWeg(); return nein("schreiben-fehlgeschlagen"); }
    } catch {
      return nein("schreiben-unklar");
    }
  }
  return null;
}

/** Änderungshistorie eines bestätigten Tauschs, je geänderter Zelle ein Eintrag. Die Herkunft „tausch“ (zählt nicht in den Kennzahlen)
 *  nur, wenn es wirklich einer ist: zwei Personen, ein Tag, die Dienste über Kreuz. Sonst ein gewöhnlicher Eintrag. */
function mitTauschHistorie(m, zellen, { vorher, nachher }, heute, jetzt) {
  const k = zellen.map((z) => `${z.person}|${z.tag}`);
  const alt = (i) => vorher[k[i]] || "-", neu = (i) => nachher[k[i]] || "-";
  const echt = zellen.length === 2 && zellen[0].tag === zellen[1].tag && zellen[0].person !== zellen[1].person && neu(0) === alt(1) && neu(1) === alt(0);
  const zeit = jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  const eintraege = zellen.map((z, i) => ({ id: `c-tausch-${randomUUID()}`, personId: z.person, datum: z.tag, von: alt(i), nach: neu(i), zeit,
    regelstand: REGELSTAND.version, vorlauf: between(heute, z.tag), ...(echt ? { quelle: HERKUNFT_TAUSCH } : {}) })).filter((e) => e.von !== e.nach);
  return { ...m, aenderungen: [...eintraege, ...(Array.isArray(m.aenderungen) ? m.aenderungen : [])].slice(0, 800) };
}

/** S2-16: Schließt ein offenes Tauschgesuch samt Mitteilung atomar im selben Bestand-Schreiben wie die Sofortänderung. */
function tauschAbschliessen(m, neuM, r, { sitzung, heute, version, jetzt }) {
  const anfragen = Array.isArray(neuM.anfragen) ? neuM.anfragen : [];
  const a = anfragen.find((x) => istObjekt(x) && String(x.id) === r.tauschAnfrageId);
  const interessent = a && Array.isArray(a.interessenten) ? a.interessenten.find((x) => String(x) === r.interessentId) : undefined;
  if (!a || a.typ !== "tausch" || a.status !== "offen"
    || (a.partnerId !== null && a.partnerId !== undefined && a.partnerId !== "")
    || interessent === undefined || String(a.personId) === r.interessentId) {
    return { absage: nein("konflikt", { text: "Das Tauschgesuch ist nicht mehr offen oder die Meldung wurde zurückgenommen." }) };
  }
  const erwartete = new Set([`${String(a.personId)}|${a.von}`, `${r.interessentId}|${a.von}`]);
  const gelieferte = new Set(r.zellen.map((z) => `${z.person}|${z.tag}`));
  if (r.zellen.length !== 2 || gelieferte.size !== 2 || ![...erwartete].every((k) => gelieferte.has(k))) {
    return { absage: nein("anfrage-ungueltig") };
  }
  const personen = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const pA = personen.get(String(a.personId));
  const pI = personen.get(r.interessentId);
  if (!pA || pA.anonym === true || !pI || pI.anonym === true) return { absage: nein("anfrage-ungueltig") };
  const ich = aktivePerson(m, personDerSitzung(sitzung), heute);
  const ichName = ich ? [ich.vorname, ich.nachname].filter(Boolean).join(" ") || String(ich.id) : "";
  const interName = [pI.vorname, pI.nachname].filter(Boolean).join(" ") || "?";
  const zeit = jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  const tagKurz = `${a.von.slice(8, 10)}.${a.von.slice(5, 7)}.`;
  const meldung = servermitteilung({
    id: `n-tausch-best-${randomUUID()}`,
    personId: a.personId,
    art: "antragEntschieden",
    titel: `Tausch am ${tagKurz} bestätigt`,
    text: `Getauscht mit ${interName}.`,
    ziel: "meine",
    quelle: { art: "sofortaenderung", ym: r.ym, version, von: ich ? ich.id : null },
  });
  const mandant = {
    ...mitteilungenAnhaengen(neuM, [meldung]),
    anfragen: anfragen.map((x) => (istObjekt(x) && String(x.id) === r.tauschAnfrageId
      ? { ...x, status: "genehmigt", partnerId: interessent, antwort: `getauscht mit ${interName}`, entschieden: zeit, durch: ichName }
      : x)),
  };
  return { mandant, meldungId: meldung.id };
}

/**
 * Die Aktion hinter POST /api/plan-sofort.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string, zustellen?: string[] }>}
 */
export async function sofortAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Sofortänderung · Rolle ${rolle} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  if (!umfangDer(sitzung)) return ab(nein("keine-berechtigung"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const raum = String(sitzung.bestand);
  const ohne = await platzhalterPersonen(store, raum);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    const b = berechnen(m, rumpf, { sitzung, heute, am, jetzt, ohne }, an);
    if (b.absage) return ab(b.absage);
    /* Review W10 M-2: Bestätigungen und Fachprüfung im Bereich der Schichtverantwortung, wie der PUT. */
    const f = await fachlich(m, b.mandant, rumpf, sitzung, heute, { pruefmodus: false, imBereich: umfangDer(sitzung) === SCHREIBEN_EINHEIT ? schichtBereich(m, sitzung) : null });
    if (f.absage) return ab(f.absage);
    let neuM = rumpf.tausch === true ? mitTauschHistorie(f.mandant, rumpf.zellen, /** @type {any} */ (b), heute, jetzt) : f.mandant;
    let zustellen = b.neueIds;
    let tauschAbgeschlossen = false;
    if (rumpf.tausch === true && rumpf.tauschAnfrageId !== undefined) {
      const t = tauschAbschliessen(m, neuM, rumpf, { sitzung, heute, version: b.version, jetzt });
      if (t.absage) return ab(t.absage);
      neuM = t.mandant;
      zustellen = [t.meldungId, ...b.neueIds];
      tauschAbgeschlossen = true;
    }
    const w = await sofortSchreiben({ store, sitzung, raum, mit, m, neuM, b, am, durch: "Sofortänderung" });
    if (w) return ab(w);
    const betroffene = new Set(b.diff.map((d) => d.person)).size;
    const neueBest = Array.isArray(neuM.bestaetigungen) ? neuM.bestaetigungen.length - (Array.isArray(m.bestaetigungen) ? m.bestaetigungen.length : 0) : 0;
    return { status: 200, ausgang: "erfolg",
      spur: `Sofortänderung · Monat ${b.ym} · Version ${b.version} · Rolle ${rolle} · Änderungen ${b.diff.length} · Betroffene ${betroffene} · Bestätigungen ${neueBest} · Mitteilungen ${zustellen.length}`,
      daten: { ok: true, geschrieben: true, ym: b.ym, version: b.version, aenderungen: b.diff.length, betroffene, mitteilungen: zustellen.length,
        ...(tauschAbgeschlossen ? { tauschAbgeschlossen: true } : {}) },
      zustellen };
  });
}
