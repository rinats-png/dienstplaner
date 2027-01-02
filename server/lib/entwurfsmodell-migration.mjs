/* ==========================================================================
   ENTWURFSMODELL — MIGRATION JE BETRIEB (P18-11, T7; docs/acc45/P18-SCHNITT.md)

   Grundlage: Vorlage 3.2/3.3 (docs/acc45/ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md) und ENTWURF-E-3 (ENTSCHIEDEN,
   Option A, docs/acc45/BETREIBERAUFGABEN.md): Horizont vom laufenden Monat bis zum letzten Monat mit Einteilungen, mindestens
   der ganze Folgemonat; die Leitung kann im Trockenlauf erweitern; sichtbare Pläne werden nie unsichtbar; Rückweg 14
   Kalendertage, nur ohne neue Veröffentlichung oder entgegenstehende Änderungen.

   POST /api/entwurfsmodell-migration
     a) ohne `bestaetigt: true`: Trockenlauf, nur lesend. Art (3.2 „planfreigabe“ bzw. 3.3 „ohne-planfreigabe“), Monate mit
        Zahl Personen und Person-Tage mit Dienst, Horizont, was unsichtbar würde, Sperre. Rumpf { bis? }.
     b) mit `bestaetigt: true` und den gesehenen `monate` (sonst 409 trockenlauf-geaendert): die Migration. Je Monat
        `migrationVermerken` (Version 1 bzw. der Freigabestand, art `migration`, keine Mitteilung); 3.3 setzt dazu
        planFreigabePflicht. Vermerk in einstellungen.entwurfsmodell.migration, Verlaufseintrag „migriert“; Spur und
        Protokoll `entwurfsmodell-migriert` nur mit Zahlen.
   POST /api/entwurfsmodell-migration-rueckweg { bestaetigt: true }
     c) eigener Serverweg (nicht über das Einrasten in rechte.mjs): binnen MIGRATION_RUECKWEG_TAGE nach der Migration, nur
        solange keine Version nach der Migration entstand (Version 2 o. ä., neue Veröffentlichung) und nichts entgegensteht
        (Entwurf auf einer migrierten Version, Pflicht oder angelegte Freigabe geändert). Entfernt genau, was die
        Migration angelegt hat, setzt die Pflicht auf den Vorwert und hängt „migration-zurueckgenommen“ an.

   Horizont (3.3) und Fenster: Die Schichtfolge ist ohne Ende sichtbar. Der Trockenlauf prüft deshalb ein Fenster von
   ENTWURF_MONATE_HOECHSTENS Monaten ab dem laufenden Monat und erweitert den Horizont selbst bis zum letzten Monat im
   Fenster, in dem heute jemand einen Dienst sieht. Was das Fenster nicht fasst (eine Einteilung dahinter oder ein
   sichtbarer Dienst im ersten Monat danach), ist nach Betreiberentscheidung 04.12.2026 Nr. 5 (a) ein Hinweis statt einer
   Sperre (`hinweis: { code: "jenseits-fenster", ab, monate }`). Die Prüfung vor der wirksamen Änderung bleibt: Die
   Bestätigung quittiert den Hinweis mit genau den gesehenen Monaten (`jenseits`, sonst 409 hinweis-unbestaetigt bzw.
   trockenlauf-geaendert). Jenseits des Fensters legt die Migration nichts an (keine Version, keine Freigabe, keine
   Mitteilung): Diese Monate sind danach Entwurf und werden nur über den gewöhnlichen, geprüften Weg veröffentlicht; jede
   solche Version schließt den Rückweg (Nr. 5 b). Vor dem laufenden Monat ändert die Migration nichts.

   Rechte: dieselben wie A-4 (entwurfsmodell-aktivierung.mjs sitzungFehler): nur die Leitung (org.edit und plan.publish)
   mit Person und zweitem Faktor; im Betrieb eine aktive, nicht anonymisierte Person (B-3, persönlicher Zugang). Nie Demo,
   Sicherungsschlüssel, Intelligence, Betreiber, Betriebsrat, Planung. Die Bestätigung verlangt zusätzlich die Aktivierung
   je Betrieb (A-4). Ohne ENTWURFSMODELL_AN antwortet jede Aktion entwurfsmodell-aus, ohne zu lesen, und daten.mjs leitet
   gar nicht hierher.
   ========================================================================== */
import { ENTWURFSMODELL_AN, ENTWURF_MONATE_HOECHSTENS, aufgeloesterMonat, betriebMarkiert, migrationVermerken } from "./entwurfsmodell.mjs";
import { sitzungFehler } from "./entwurfsmodell-aktivierung.mjs";
import { eigenerBetrieb } from "./plan-veroeffentlichen.mjs";
import { aktivePerson } from "./plan-entwurf.mjs";
import { freigegebeneMonate, planFreigabeAktiv } from "./planfreigabe.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";

export const MIGRATION_RUECKWEG_TAGE = 14;
const STATUS = Object.freeze({ "keine-berechtigung": 403, "zweiter-faktor-noetig": 403, "entwurfsmodell-aus": 409, "betrieb-unbekannt": 404,
  "anfrage-ungueltig": 400, "nicht-aktiv": 409, "schon-migriert": 409, "hinweis-unbestaetigt": 409, "trockenlauf-geaendert": 409,
  "nicht-migriert": 409, "rueckweg-zu": 409, "aenderung-entgegen": 409, "konflikt": 409, "bestand-grenze": 422, "schreiben-unklar": 500 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const nein = (code) => ({ status: STATUS[code] || 409, daten: { ok: false, code } });
const nurFelder = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));

/** Monat JJJJ-MM um n Monate versetzt. */
export function monatPlus(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${String(Math.floor(i / 12)).padStart(4, "0")}-${String((i % 12) + 1).padStart(2, "0")}`;
}
const monateVonBis = (von, bis) => { const out = []; for (let ym = von; ym <= bis; ym = monatPlus(ym, 1)) out.push(ym); return out; };

/** Zahl der Personen und Person-Tage mit Dienst im aufgelösten Monat (ohne Namen). */
function zahlen(m, ym) {
  const a = aufgeloesterMonat(m, ym);
  const personen = new Set();
  let tage = 0;
  for (const [k, w] of Object.entries(a)) if (w !== "-") { tage++; personen.add(k.split("|")[0]); }
  return { ym, personen: personen.size, tage };
}

/* Monate mit Einteilung (Schlüssel Person|JJJJ-MM-TT in abweichungen) ab `ab`. */
function einteilungsMonate(m, ab) {
  const out = new Set();
  for (const [k, w] of Object.entries(istObjekt(m.abweichungen) ? m.abweichungen : {})) {
    const tag = String(k).split("|")[1];
    if (w === undefined || w === null || typeof tag !== "string") continue;
    const ym = tag.slice(0, 7);
    if (MONAT.test(ym) && ym >= ab) out.add(ym);
  }
  return [...out].sort();
}

/**
 * Trockenlauf (rein): was die Migration täte. Wirft nie; `bis` ungültig → { fehler: "anfrage-ungueltig" }.
 * @param {any} m Betrieb @param {string} heute JJJJ-MM-TT @param {{ bis?: any }} [o]
 */
export function migrationsplan(m, heute, { bis } = {}) {
  const von = heute.slice(0, 7);
  const fensterBis = monatPlus(von, ENTWURF_MONATE_HOECHSTENS - 1);
  const e = istObjekt(m.einstellungen) && istObjekt(m.einstellungen.entwurfsmodell) ? m.einstellungen.entwurfsmodell : {};
  const sperreVorab = istObjekt(e.migration) && !istObjekt(e.migration.zurueckgenommen) ? "schon-migriert"
    : !betriebMarkiert(m) ? "nicht-aktiv" : null;
  if (planFreigabeAktiv(m)) {
    /* 3.2: datenneutral — je freigegebenem Monat eine Version; nicht Freigegebenes bleibt Entwurf, wie heute. */
    if (bis !== undefined) return { fehler: "anfrage-ungueltig" };
    return { art: "planfreigabe", monate: [...freigegebeneMonate(m)].sort().map((ym) => zahlen(m, ym)), horizont: null, unsichtbar: [],
      hinweis: null, sperre: sperreVorab };
  }
  if (bis !== undefined && !(typeof bis === "string" && MONAT.test(bis) && bis >= von && bis <= fensterBis)) return { fehler: "anfrage-ungueltig" };
  /* 3.3 Horizont nach ENTWURF-E-3. */
  const eingeteilt = einteilungsMonate(m, von);
  const letzter = eingeteilt.length ? eingeteilt[eingeteilt.length - 1] : null;
  const folge = monatPlus(von, 1);
  const grundBis = letzter && letzter > folge ? letzter : folge;
  let ende = typeof bis === "string" && bis > grundBis ? bis : grundBis;
  /* Sichtbare Pläne nie unsichtbar: im Fenster selbst erweitern. */
  const sichtbar = (ym) => zahlen(m, ym).tage > 0;
  let erweitert = false;
  for (let ym = monatPlus(ende, 1); ym <= fensterBis; ym = monatPlus(ym, 1))
    if (sichtbar(ym)) { ende = ym; erweitert = true; }
  /* Was das Fenster nicht fasst: Einteilungen dahinter und der erste Monat danach (Schichtfolge). */
  const jenseits = [...new Set([monatPlus(fensterBis, 1), ...eingeteilt.filter((ym) => ym > fensterBis)])].sort();
  const unsichtbar = jenseits.map((ym) => zahlen(m, ym)).filter((z) => z.tage > 0);
  const bisWirklich = ende > fensterBis ? fensterBis : ende;
  return {
    art: "ohne-planfreigabe",
    monate: monateVonBis(von, bisWirklich).map((ym) => zahlen(m, ym)),
    horizont: { von, bis: bisWirklich, grundBis, letzterMitEinteilungen: letzter, fensterBis, erweitert },
    unsichtbar,
    /* Nr. 5 (a): Hinweis statt Sperre; ab dem ersten Monat nach dem Fenster gilt er für alle späteren Monate. */
    hinweis: unsichtbar.length ? { code: "jenseits-fenster", ab: monatPlus(fensterBis, 1), monate: unsichtbar.map((z) => z.ym) } : null,
    sperre: sperreVorab,
  };
}

/** Lesen unter der Raumsperre, Betrieb und Person prüfen, dann `tun` (gibt { absage } | { lesen } | { mandant, ... }). */
async function mitBetrieb({ store, sitzung, heute, ab, durch }, tun) {
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    if (!istObjekt(m)) return ab(nein("betrieb-unbekannt"));
    if (!aktivePerson(m, sitzung.person, heute)) return ab(nein("keine-berechtigung"));
    const e = tun(m);
    if (e.absage) return ab(e.absage);
    if (e.lesen) return { status: 200, ausgang: "erfolg", spur: e.spur, daten: { ok: true, ...e.lesen } };
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? e.mandant : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      return ab(nein("schreiben-unklar"));
    }
    return { status: 200, ausgang: e.ausgang, spur: e.spur, daten: { ok: true, ...e.daten } };
  });
}

/**
 * POST /api/entwurfsmodell-migration: Trockenlauf (ohne bestaetigt) oder Migration (bestaetigt: true).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a @param {any} [an] Schalter — nur für Prüfungen
 */
export async function migrationAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const durch = "Entwurfsmodell Migration";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `${durch} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  const sf = sitzungFehler(sitzung);
  if (sf) return ab(nein(sf));
  const r = istObjekt(rumpf) ? rumpf : {};
  if (!nurFelder(r, ["bis", "bestaetigt", "monate", "jenseits"])) return ab(nein("anfrage-ungueltig"));
  const bestaetigt = r.bestaetigt === true;
  if (bestaetigt && !(Array.isArray(r.monate) && r.monate.length <= 120 && r.monate.every((x) => typeof x === "string" && MONAT.test(x))))
    return ab(nein("anfrage-ungueltig"));
  if (hat(r, "jenseits") && !(Array.isArray(r.jenseits) && r.jenseits.length <= 120 && r.jenseits.every((x) => typeof x === "string" && MONAT.test(x))))
    return ab(nein("anfrage-ungueltig"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const von = String(sitzung.person);
  return mitBetrieb({ store, sitzung, heute, ab, durch }, (m) => {
    const plan = migrationsplan(m, heute, { bis: r.bis });
    if (plan.fehler) return { absage: nein(plan.fehler) };
    const yms = plan.monate.map((x) => x.ym);
    const zahl = `Art ${plan.art} · Monate ${yms.length}`;
    if (!bestaetigt) return { lesen: plan, spur: `${durch} Trockenlauf · ${zahl} · Sperre ${plan.sperre || "keine"} · Hinweis ${plan.hinweis ? plan.hinweis.monate.length : 0}` };
    if (plan.sperre) return { absage: nein(plan.sperre) };
    if (JSON.stringify(r.monate) !== JSON.stringify(yms)) return { absage: nein("trockenlauf-geaendert") };
    /* Nr. 5 (a): Der Hinweis jenseits des Fensters ist ausdrücklich mit genau den gesehenen Monaten quittiert. */
    const gesehen = Array.isArray(r.jenseits) ? r.jenseits : [];
    if (plan.hinweis && gesehen.length === 0) return { absage: nein("hinweis-unbestaetigt") };
    if (JSON.stringify(gesehen) !== JSON.stringify(plan.hinweis ? plan.hinweis.monate : [])) return { absage: nein("trockenlauf-geaendert") };
    const jenseits = plan.hinweis ? { ab: plan.hinweis.ab, monate: plan.hinweis.monate } : null;
    /* Bestätigt: je Monat die Version (migrationVermerken lässt eine vorhandene unverändert). */
    const vorV = istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {};
    const vorF = istObjekt(m.freigaben) ? m.freigaben : {};
    let neu = m;
    for (const ym of yms) neu = migrationVermerken(neu, ym, { am, von, rolle: String(sitzung.rolle) });
    const angelegt = yms.filter((ym) => !hat(vorV, ym));
    const freigabenAngelegt = yms.filter((ym) => !hat(vorF, ym) && istObjekt(neu.freigaben) && hat(neu.freigaben, ym));
    const ein = istObjekt(neu.einstellungen) ? neu.einstellungen : {};
    const pflichtVorher = hat(ein, "planFreigabePflicht") ? ein.planFreigabePflicht : null;
    const e = istObjekt(ein.entwurfsmodell) ? ein.entwurfsmodell : {};
    const versionen = Object.fromEntries(Object.entries(istObjekt(neu.veroeffentlichung) ? neu.veroeffentlichung : {})
      .map(([ym, v]) => [ym, istObjekt(v) ? v.version : null]));
    const migration = { am, von, art: plan.art, monate: yms, angelegt, freigabenAngelegt, pflichtVorher, versionen, ...(jenseits ? { jenseits } : {}) };
    const einstellungen = { ...ein, ...(plan.art === "ohne-planfreigabe" ? { planFreigabePflicht: true } : {}),
      entwurfsmodell: { ...e, migration, verlauf: [...(Array.isArray(e.verlauf) ? e.verlauf : []), { aktion: "migriert", am, von, monate: yms.length,
        ...(jenseits ? { jenseits: jenseits.monate.length } : {}) }] } };
    const spurHinweis = jenseits ? ` · Hinweis jenseits ${jenseits.monate.length}` : "";
    return { mandant: { ...neu, einstellungen }, ausgang: "entwurfsmodell-migriert", spur: `Entwurfsmodell migriert · ${zahl}${spurHinweis}`,
      daten: { migriert: true, art: plan.art, monate: yms, jenseits } };
  });
}

/**
 * Grund, warum der Rückweg zu ist, oder null (rein). `rueckweg-zu`: Frist oder eine Version nach der Migration;
 * `aenderung-entgegen`: Entwurf auf einer migrierten Version, Pflicht oder angelegte Freigabe geändert.
 * @param {any} m @param {any} mig einstellungen.entwurfsmodell.migration @param {Date} jetzt
 */
export function rueckwegFehler(m, mig, jetzt) {
  if (!istObjekt(mig) || !(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return "rueckweg-zu";
  const seit = Date.parse(typeof mig.am === "string" ? mig.am : "");
  if (!Number.isFinite(seit) || seit > jetzt.getTime() || jetzt.getTime() - seit > MIGRATION_RUECKWEG_TAGE * 86400000) return "rueckweg-zu";
  if (!Array.isArray(mig.angelegt) || !Array.isArray(mig.freigabenAngelegt)) return "rueckweg-zu";
  /* Keine neue Veröffentlichung: dieselben Monate mit denselben Versionen wie nach der Migration, die angelegten
     Versionen noch genau die der Migration (ein Verlaufseintrag). */
  const v = istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {};
  const soll = istObjekt(mig.versionen) ? mig.versionen : {};
  if (Object.keys(v).length !== Object.keys(soll).length) return "rueckweg-zu";
  for (const [ym, x] of Object.entries(v)) if (!hat(soll, ym) || !istObjekt(x) || x.version !== soll[ym]) return "rueckweg-zu";
  for (const ym of mig.angelegt)
    if (!istObjekt(v[ym]) || v[ym].art !== "migration" || !Array.isArray(v[ym].verlauf) || v[ym].verlauf.length !== 1) return "rueckweg-zu";
  /* Entgegenstehende Änderungen. */
  const angelegt = new Set(mig.angelegt);
  if (istObjekt(m.entwuerfe) && Object.keys(m.entwuerfe).some((ym) => angelegt.has(ym))) return "aenderung-entgegen";
  if (istObjekt(m.entwurfAbweichungen) && Object.keys(m.entwurfAbweichungen).some((k) => angelegt.has(String(k).split("|")[1]?.slice(0, 7))))
    return "aenderung-entgegen";
  const f = istObjekt(m.freigaben) ? m.freigaben : {};
  for (const ym of mig.freigabenAngelegt)
    if (!istObjekt(f[ym]) || f[ym].stand !== 1 || f[ym].zeit !== mig.am || f[ym].durch !== null) return "aenderung-entgegen";
  const pflicht = istObjekt(m.einstellungen) ? m.einstellungen.planFreigabePflicht : undefined;
  if (mig.art === "ohne-planfreigabe" && pflicht !== true) return "aenderung-entgegen";
  return null;
}

/**
 * POST /api/entwurfsmodell-migration-rueckweg { bestaetigt: true }.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a @param {any} [an] Schalter — nur für Prüfungen
 */
export async function migrationRueckwegAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const durch = "Entwurfsmodell Migration Rückweg";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `${durch} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  const sf = sitzungFehler(sitzung);
  if (sf) return ab(nein(sf));
  if (!istObjekt(rumpf) || rumpf.bestaetigt !== true || !nurFelder(rumpf, ["bestaetigt"])) return ab(nein("anfrage-ungueltig"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const von = String(sitzung.person);
  return mitBetrieb({ store, sitzung, heute, ab, durch }, (m) => {
    const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
    const e = istObjekt(ein.entwurfsmodell) ? ein.entwurfsmodell : {};
    const mig = istObjekt(e.migration) && !istObjekt(e.migration.zurueckgenommen) ? e.migration : null;
    if (!mig) return { absage: nein("nicht-migriert") };
    const grund = rueckwegFehler(m, mig, jetzt);
    if (grund) return { absage: nein(grund) };
    const veroeffentlichung = { ...(istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {}) };
    for (const ym of mig.angelegt) delete veroeffentlichung[ym];
    const freigaben = { ...(istObjekt(m.freigaben) ? m.freigaben : {}) };
    for (const ym of mig.freigabenAngelegt) delete freigaben[ym];
    const einstellungen = { ...ein };
    if (mig.art === "ohne-planfreigabe") {
      if (mig.pflichtVorher === null) delete einstellungen.planFreigabePflicht;
      else einstellungen.planFreigabePflicht = mig.pflichtVorher;
    }
    einstellungen.entwurfsmodell = { ...e, migration: { ...mig, zurueckgenommen: { am, von } },
      verlauf: [...(Array.isArray(e.verlauf) ? e.verlauf : []), { aktion: "migration-zurueckgenommen", am, von }] };
    const neu = { ...m, freigaben, einstellungen };
    if (Object.keys(veroeffentlichung).length) neu.veroeffentlichung = veroeffentlichung;
    else delete neu.veroeffentlichung;
    return { mandant: neu, ausgang: "entwurfsmodell-migration-zurueckgenommen",
      spur: `Entwurfsmodell Migration zurückgenommen · Monate ${mig.angelegt.length}`, daten: { zurueckgenommen: true } };
  });
}
