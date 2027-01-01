/* ==========================================================================
   VIER-AUGEN-PRINZIP BEI DER LOHNABRECHNUNG JE BETRIEB (Betreiberentscheidung 01.01.2027, Variante C;
   ersetzt W52/S7 vom 04.12.2026 Nr. 1: keine Vorankündigungsfrist, kein 1.-Kalendertag-Zwang, keine Verschiebung auf den
   übernächsten Monat, keine Betreiberhoheit im Kundenprozess)

   GET  /api/lohnfreigabe-vieraugen   Ansicht (Rollen mit org.edit)
   POST /api/lohnfreigabe-vieraugen { aktiv, wirksam: "sofort"|"naechsterMonat"|"monat", ab?, begruendung? }  Änderung/Vormerkung
   POST /api/lohnfreigabe-vieraugen { zuruecknehmen: true }                                                  Vormerkung zurücknehmen
   (daten.mjs: org.edit, personengebunden, zweiter Faktor, frische Anmeldung, Bremse, Raumsperre — wie andere sicherheitsrelevante
   Einstellungen; der Betreiber führt im Kundenprozess nichts mehr ein.)

   Regeln je Vorgang: Eine Regel gilt für Abschlussvorgänge, die ab ihrem Wirksamkeitszeitpunkt BEGINNEN. Der Abschluss schreibt
   sie am Monatseintrag fest (monatsabschluss.mjs, Feld `regel`); ein laufender Vorgang behält sie — eine Deaktivierung nimmt ihm die
   zweite Freigabe nie, eine Aktivierung legt sie ihm nie nachträglich auf (schalter.mjs zweiteFreigabeFuer/-BeiAbschluss). Abgeschlossene
   Monate und Exportnachweise bleiben unberührt. Die Regelliste ist nur anhängend (Wirksames ändert sich nie), nur Vorgemerktes lässt sich
   ändern oder zurücknehmen. Aktivieren geht nur mit mindestens zwei verschiedenen, tatsächlich verfügbaren Freigabeberechtigten; spätere
   Austritte oder Rollenänderungen senken den Schutz NICHT automatisch (neue Exporte warten dann, bis wieder zwei verfügbar sind).

   Datenformat und Altformat: siehe schalter.mjs (lohnRegeln). Der Schreibweg ist der einzige, der einstellungen.lohnFreigabeStandard
   ändert (PUT /api/bestand und die Wiederherstellung halten den gespeicherten Stand: lohnfreigabe-person.mjs lohnfreigabeAusGespeichert);
   das Protokoll (`protokoll`) hält je Änderung Betrieb (durch den Ort), verantwortliche Person, Zeitpunkt, alt/neu, Wirksamkeitszeitpunkt,
   Regelversion und die Begründung; die Betriebsspur nennt nie die Begründung.

   Wiederherstellung nach Hostverlust: Jede wirksam werdende oder vorgemerkte Aktivierung bekommt eine signierte Quittung (ohne
   Personenbezug); der Betreiber stellt mit ihr (POST /api/lohnfreigabe-standard { wiederherstellen }) die Aktivierung wieder her — das
   ist der einzige verbleibende Betreiberweg, und er stellt nur Schutz wieder her. Eine danach vom Betrieb sofort beendete oder
   zurückgenommene Aktivierung steht im Widerrufbuch und kommt mit der alten Quittung nicht wieder.
   ========================================================================== */
import { lohnRegeln, lohnRegelJetzt, lohnRegelEffektiv, berlinTagBeginnMs, vorgangsRegel } from "./schalter.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { personAktiv, widerrufPruefwert, tagGueltig } from "./lohnfreigabe-person.mjs";
import { widerrufen, buchStand } from "./lohnfreigabe-zugang.mjs";
import { createHmac } from "node:crypto";
import { hmacMitUebergang } from "./pfeffer-pruefen.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
export const STANDARD_ART = "lohnStandardAngekuendigt";
export const WIRKSAMKEITEN = Object.freeze(["sofort", "naechsterMonat", "monat"]);
/** Höchstzahl gespeicherter Regeln und Protokolleinträge (Überlaufschutz; das Protokoll behält die jüngsten). */
export const REGELN_MAX = 100;
export const PROTOKOLL_MAX = 200;
/** Wie weit im Voraus ein frei gewählter Monat liegen darf. */
export const MONATE_VORAUS_MAX = 24;
export const BEGRUENDUNG_MAX = 500;
/** Mindestzahl verschiedener, verfügbarer Freigabeberechtigter zum Aktivieren. */
export const BERECHTIGTE_MIN = 2;
const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/** „Juni 2027“ @param {string} ym */
export const monatText = (ym) => `${MONATSNAMEN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** Monat plus n Monate. @param {string} ym @param {number} n */
export const plus = (ym, n) => { const i = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
/** Anzeigename einer Person ohne Fachbegriffe. @param {any} p */
export const personName = (p) => (istObjekt(p) ? ([p.vorname, p.nachname].filter((x) => typeof x === "string" && x.trim()).join(" ").trim() || (typeof p.name === "string" ? p.name.trim() : "")) : "") || "Person";

/* ---------- Lesen ---------- */

/** Die gespeicherten Regeln mit allen Feldern (Altformat umgerechnet), aufsteigend. @param {any} m */
function regelListe(m) {
  const e = istObjekt(m && m.einstellungen) && istObjekt(m.einstellungen.lohnFreigabeStandard) ? m.einstellungen.lohnFreigabeStandard : null;
  const norm = lohnRegeln(m);
  if (e && Array.isArray(e.regeln)) {
    /* Felder der gültigen Einträge mitnehmen (lohnRegeln liefert nur die gültigen, sortiert — hier dieselbe Auswahl, voll). */
    const roh = e.regeln.filter((r) => istObjekt(r) && Number.isInteger(r.version) && r.version >= 0 && typeof r.aktiv === "boolean"
      && typeof r.wirksamAb === "string" && Number.isFinite(Date.parse(r.wirksamAb)));
    return roh.map((r) => ({ ...r, wirksamAbMs: Date.parse(r.wirksamAb) })).sort((a, b) => a.wirksamAbMs - b.wirksamAbMs || a.version - b.version);
  }
  return norm.map((r) => ({ version: r.version, aktiv: r.aktiv, wirksam: "altformat", ab: e && typeof e.ab === "string" ? e.ab : null,
    wirksamAb: r.wirksamAb, wirksamAbMs: r.wirksamAbMs, am: r.am, von: { name: "Betreiber" } }));
}
const protokollListe = (m) => {
  const e = istObjekt(m && m.einstellungen) && istObjekt(m.einstellungen.lohnFreigabeStandard) ? m.einstellungen.lohnFreigabeStandard : null;
  return e && Array.isArray(e.protokoll) ? e.protokoll.filter(istObjekt) : [];
};
const wirksamText = (wirksam, ab, wirksamAb) => (wirksam === "sofort" ? "sofort für neue Abschlussvorgänge"
  : wirksam === "altformat" || wirksam === "wiederhergestellt" ? `ab ${monatText(ab || String(wirksamAb).slice(0, 7))}`
  : `ab ${monatText(ab)}`);

/** Anzahl Abschlussvorgänge, die ihre (zweite Freigabe verlangende) Regel behalten. @param {any} m */
export function laufendeVorgaenge(m) {
  const a = istObjekt(m && m.monatsabschluss) ? m.monatsabschluss : {};
  return Object.keys(a).filter((monat) => {
    const e = a[monat];
    if (!istObjekt(e) || istObjekt(e.lohnexport) || e.lohnexportiert === true) return false;
    const v = vorgangsRegel(m, monat);
    return v !== null && v.zweiteFreigabe === true;
  }).length;
}

/**
 * Was die Verwaltung des Vier-Augen-Prinzips anzeigt (eine Person mit org.edit; ohne Geheimnisse). `ctx.berechtigte` liefert daten.mjs
 * (Freigabeberechtigte mit Angabe, ob ein Zugang tatsächlich besteht), `ctx.darfAendern` die Sitzungsprüfung.
 * @param {any} m @param {Date} jetzt @param {string} heute @param {{berechtigte: {id: any, name: string, rolle: string, verfuegbar: boolean, grund?: string}[], darfAendern: boolean}} ctx
 */
export function vierAugenAnsicht(m, jetzt, heute, ctx) {
  const ms = jetzt.getTime();
  const ym = heute.slice(0, 7);
  const liste = regelListe(m);
  const jetztRegel = lohnRegelEffektiv(m, jetzt);
  const vorgemerkt = liste.filter((r) => r.wirksamAbMs > ms).at(-1) || null;
  const berechtigte = Array.isArray(ctx && ctx.berechtigte) ? ctx.berechtigte : [];
  const verfuegbar = berechtigte.filter((b) => b.verfuegbar === true).length;
  const fehlend = verfuegbar >= BERECHTIGTE_MIN ? [] : [{
    code: "VIERAUGEN_ZU_WENIG",
    text: `Zurzeit ${verfuegbar === 0 ? "ist keine Person" : "ist nur eine Person"} verfügbar, die den Lohnexport freigeben darf. Für das Vier-Augen-Prinzip braucht es mindestens zwei verschiedene Personen mit eigenem Zugang.`,
    loesung: "Laden Sie in der Berechtigungsverwaltung eine weitere Person mit der Rolle Leitung ein oder richten Sie ihren Zugang ein.",
    ziel: "berechtigungen" }];
  const laufend = laufendeVorgaenge(m);
  const auswirkung = [
    "Die Einstellung gilt nur für neue Abschlussvorgänge ab dem Wirksamkeitszeitpunkt. Abgeschlossene Monate, bestätigte Lohnexporte und bereits laufende Vorgänge bleiben unverändert.",
    ...(jetztRegel.aktiv ? ["Bei neuen Abschlussvorgängen gibt eine berechtigte Person den Lohnexport frei und eine zweite bestätigt ihn."] : []),
    ...(laufend > 0 ? [`${laufend === 1 ? "Ein laufender Abschlussvorgang behält" : `${laufend} laufende Abschlussvorgänge behalten`} die zweite Freigabe, auch wenn Sie die Einstellung deaktivieren.`] : []),
    ...(jetztRegel.aktiv && verfuegbar < BERECHTIGTE_MIN ? ["Achtung: Zurzeit sind weniger als zwei Freigabeberechtigte verfügbar. Der Schutz bleibt bestehen; neue Lohnexporte warten, bis wieder zwei Personen verfügbar sind."] : []),
    ...(vorgemerkt ? [`Vorgemerkt: ${vorgemerkt.aktiv ? "Aktivierung" : "Deaktivierung"} ${wirksamText(vorgemerkt.wirksam, vorgemerkt.ab, vorgemerkt.wirksamAb)}. Bis dahin können Sie die Vormerkung ändern oder zurücknehmen.`] : []),
  ];
  const vorm = vorgemerkt ? {
    version: vorgemerkt.version, aktiv: vorgemerkt.aktiv, wirksam: vorgemerkt.wirksam, ab: vorgemerkt.ab ?? null, wirksamAb: vorgemerkt.wirksamAb,
    wirksamText: wirksamText(vorgemerkt.wirksam, vorgemerkt.ab, vorgemerkt.wirksamAb), am: vorgemerkt.am ?? null,
    von: { name: istObjekt(vorgemerkt.von) && typeof vorgemerkt.von.name === "string" ? vorgemerkt.von.name : "" },
    ...(typeof vorgemerkt.begruendung === "string" && vorgemerkt.begruendung ? { begruendung: vorgemerkt.begruendung } : {}) } : null;
  const altProtokoll = (Array.isArray(m && m.einstellungen && m.einstellungen.lohnFreigabeStandard && m.einstellungen.lohnFreigabeStandard.verlauf)
    ? m.einstellungen.lohnFreigabeStandard.verlauf : []).filter((x) => istObjekt(x) && x.aktion === "eingefuehrt" && typeof x.am === "string" && typeof x.ab === "string")
    .map((x) => ({ am: x.am, von: { name: "Betreiber" }, alt: false, neu: true, wirksamAb: x.am, version: 0, aktion: "eingefuehrt" }));
  const protokoll = [...(protokollListe(m).length ? [] : altProtokoll), ...protokollListe(m)].slice(-20).map((p) => ({
    am: p.am, von: { name: istObjekt(p.von) && typeof p.von.name === "string" ? p.von.name : "" }, alt: typeof p.alt === "boolean" ? p.alt : null,
    neu: p.neu === true, wirksamAb: p.wirksamAb ?? null, version: Number.isInteger(p.version) ? p.version : 0, aktion: String(p.aktion),
    ...(typeof p.begruendung === "string" && p.begruendung ? { begruendung: p.begruendung } : {}) }));
  return {
    aktiv: jetztRegel.aktiv, version: jetztRegel.version, seit: jetztRegel.seit,
    vormerkung: vorm,
    berechtigte: berechtigte.map((b) => ({ id: b.id, name: b.name, rolle: b.rolle, verfuegbar: b.verfuegbar === true, ...(b.verfuegbar === true ? {} : { grund: b.grund || "Kein eigener Zugang eingerichtet." }) })),
    voraussetzungen: { erfuellt: fehlend.length === 0, verfuegbar, benoetigt: BERECHTIGTE_MIN, fehlend },
    laufendeVorgaenge: laufend, auswirkung,
    optionen: { sofort: true, naechsterMonat: plus(ym, 1), monatMin: plus(ym, 1), monatMax: plus(ym, MONATE_VORAUS_MAX) },
    darfAendern: !!(ctx && ctx.darfAendern),
    protokoll,
  };
}

/* ---------- Ändern ---------- */

/** Menschenlesbar, wann eine Änderung wirkt (für die Mitteilung). */
const wannText = (wirksam, ab) => (wirksam === "sofort" ? "sofort" : `ab ${monatText(ab)}`);

/**
 * Änderung oder Rücknahme der Vormerkung (rein). Berechtigung, zweiten Faktor und frische Anmeldung prüft daten.mjs.
 * @param {any} m Betrieb @param {any} r Rumpf (ohne mandantId, ohne Code) @param {{personId: any, name?: string|null}} wer
 * @param {Date} jetzt @param {string} heute JJJJ-MM-TT (Berlin) @param {{verfuegbar: number}} ctx
 * @returns {{ status: number, code?: string, grund: string, voraussetzungen?: any } | { mandant: any, ereignis: any, mitteilungen: number, widerruf: string[], neueRegel: any }}
 */
export function vierAugenAendern(m, r, wer, jetzt, heute, ctx) {
  const x = istObjekt(r) ? r : {};
  const zurueck = x.zuruecknehmen === true;
  const erlaubt = zurueck ? ["zuruecknehmen"] : ["aktiv", "wirksam", "ab", "begruendung"];
  if (!Object.keys(x).every((k) => erlaubt.includes(k)) || !tagGueltig(heute) || !(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())
    || !istObjekt(wer) || wer.personId === undefined || wer.personId === null || wer.personId === "")
    return { status: 400, grund: "Angaben: aktiv (ja/nein), wirksam (sofort, naechsterMonat oder monat mit ab) und optional begruendung — oder zuruecknehmen: true." };
  const begruendungRoh = typeof x.begruendung === "string"
    ? [...x.begruendung].map((ch) => { const c = ch.charCodeAt(0); return c <= 0x1f || c === 0x7f ? " " : ch; }).join("")
    : "";
  const begruendung = begruendungRoh.trim();
  if (x.begruendung !== undefined && (typeof x.begruendung !== "string" || begruendung.length > BEGRUENDUNG_MAX))
    return { status: 400, grund: `Die Begründung darf höchstens ${BEGRUENDUNG_MAX} Zeichen haben.` };
  const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const std = istObjekt(ein.lohnFreigabeStandard) ? ein.lohnFreigabeStandard : null;
  const ms = jetzt.getTime();
  const liste = regelListe(m);
  const wirksame = liste.filter((e) => e.wirksamAbMs <= ms);
  const vorgemerkt = liste.filter((e) => e.wirksamAbMs > ms);
  const aktuell = lohnRegelEffektiv(m, jetzt).aktiv;
  const protokoll = protokollListe(m);
  const am = jetzt.toISOString();
  const von = { personId: wer.personId, name: typeof wer.name === "string" && wer.name ? wer.name : null };
  /** @type {string[]} */
  const widerruf = [];
  /** Vorgemerkte Aktivierungen, die wegfallen, stehen im Widerrufbuch (eine alte Quittung bringt sie nicht wieder). */
  const fallenWeg = (xs) => { for (const e of xs) if (e.aktiv && typeof e.am === "string") widerruf.push(e.am); };
  const version = Math.max(0, ...liste.map((e) => e.version), ...protokoll.map((p) => (Number.isInteger(p.version) ? p.version : 0))) + 1;

  let neueListe; let eintrag; let neueRegel = null; let text;
  if (zurueck || (x.aktiv === aktuell && vorgemerkt.length)) {
    if (!vorgemerkt.length) return { status: 409, code: "VIERAUGEN_KEINE_VORMERKUNG", grund: "Es ist keine Änderung vorgemerkt, die zurückgenommen werden könnte." };
    const v = vorgemerkt.at(-1);
    fallenWeg(vorgemerkt);
    neueListe = wirksame;
    eintrag = { am, aktion: "zurueckgenommen", von, alt: v.aktiv, neu: aktuell, wirksam: v.wirksam, ab: v.ab ?? null, wirksamAb: v.wirksamAb, version: v.version,
      ...(begruendung ? { begruendung } : {}) };
    text = `Die vorgemerkte Änderung des Vier-Augen-Prinzips bei der Lohnabrechnung (${v.aktiv ? "Aktivierung" : "Deaktivierung"} ${wirksamText(v.wirksam, v.ab, v.wirksamAb)}) wurde zurückgenommen. Es bleibt bei der bisherigen Einstellung.`;
  } else {
    if (typeof x.aktiv !== "boolean" || !WIRKSAMKEITEN.includes(x.wirksam))
      return { status: 400, grund: "Angaben: aktiv (ja/nein), wirksam (sofort, naechsterMonat oder monat mit ab) und optional begruendung — oder zuruecknehmen: true." };
    if (x.aktiv === aktuell) return { status: 409, code: "VIERAUGEN_UNVERAENDERT", grund: `Das Vier-Augen-Prinzip ist bereits ${aktuell ? "aktiviert" : "deaktiviert"}.` };
    let ab = null; let wirksamAbMs = ms;
    if (x.wirksam === "naechsterMonat") ab = plus(heute.slice(0, 7), 1);
    else if (x.wirksam === "monat") {
      ab = typeof x.ab === "string" ? x.ab : null;
      if (!ab || !MONAT.test(ab) || ab <= heute.slice(0, 7) || ab > plus(heute.slice(0, 7), MONATE_VORAUS_MAX))
        return { status: 409, code: "VIERAUGEN_MONAT", grund: `Der gewählte Monat muss in der Zukunft liegen (frühestens ${monatText(plus(heute.slice(0, 7), 1))}, spätestens ${monatText(plus(heute.slice(0, 7), MONATE_VORAUS_MAX))}).` };
    } else if (x.ab !== undefined) return { status: 400, grund: "ab gilt nur bei wirksam: monat." };
    if (ab !== null) {
      wirksamAbMs = berlinTagBeginnMs(`${ab}-01`);
      if (!Number.isFinite(wirksamAbMs)) return { status: 400, grund: "Ungültiger Monat." };
    }
    if (x.aktiv === true && !(ctx && ctx.verfuegbar >= BERECHTIGTE_MIN))
      return { status: 409, code: "VIERAUGEN_VORAUSSETZUNG",
        grund: `Aktivieren geht erst, wenn mindestens zwei verschiedene Personen den Lohnexport freigeben können und tatsächlich einen eigenen Zugang haben (verfügbar: ${ctx ? ctx.verfuegbar : 0}).` };
    if (liste.length >= REGELN_MAX) return { status: 409, grund: "Die Liste der Einstellungen ist voll. Bitte wenden Sie sich an den Support." };
    fallenWeg(vorgemerkt);
    const wirksamAb = new Date(wirksamAbMs).toISOString();
    neueRegel = { version, aktiv: x.aktiv, wirksam: x.wirksam, ...(ab ? { ab } : {}), wirksamAb, am, von,
      ...(begruendung ? { begruendung } : {}) };
    neueListe = [...wirksame, neueRegel];
    const sofort = x.wirksam === "sofort";
    eintrag = { am, aktion: sofort ? "wirksam" : (vorgemerkt.length ? "geaendert" : "vorgemerkt"), von, alt: aktuell, neu: x.aktiv, wirksam: x.wirksam,
      ab, wirksamAb, version, ...(begruendung ? { begruendung } : {}) };
    /* Sofort beendeter Schutz: die gerade wirkende Aktivierung steht im Widerrufbuch (eine alte Quittung stellt sie nicht wieder her). */
    if (sofort && x.aktiv === false) for (const e of wirksame.slice().reverse()) { if (e.aktiv && typeof e.am === "string") { widerruf.push(e.am); break; } }
    text = x.aktiv
      ? `Im Betrieb gilt ${wannText(x.wirksam, ab)} bei der Lohnabrechnung das Vier-Augen-Prinzip: Den Lohnexport und die abrechnungsrelevanten Korrekturen bestätigt eine zweite berechtigte Person. Es gilt nur für neue Abschlussvorgänge; abgeschlossene Monate bleiben unverändert.`
      : `Im Betrieb entfällt ${wannText(x.wirksam, ab)} das Vier-Augen-Prinzip bei der Lohnabrechnung für neue Abschlussvorgänge. Bereits laufende Abschlussvorgänge behalten die zweite Freigabe.`;
  }
  const alteWerte = std ? { ...std } : {};
  /* Altformat-Felder (ab, eingefuehrtAm, von, zurueckgenommen) entfallen; das alte Protokoll `verlauf` bleibt lesbar. */
  const { ab: _ab, eingefuehrtAm: _ea, von: _v, zurueckgenommen: _z, regeln: _r, protokoll: _p, schema: _s, ...rest } = alteWerte; // eslint-disable-line no-unused-vars
  const neuStd = { ...rest, schema: 2,
    regeln: neueListe.map(({ wirksamAbMs: _ms, ...e }) => e),   // eslint-disable-line no-unused-vars
    protokoll: [...protokoll, eintrag].slice(-PROTOKOLL_MAX) };
  const marke = am.replace(/[^0-9]/g, "");
  const ziele = (Array.isArray(m.personen) ? m.personen : []).filter((p) => personAktiv(p, heute) && p.rolle === "leitung" && p.id !== undefined && p.id !== null);
  const neu = ziele.map((p) => servermitteilung({ id: `n-lohnstd-${eintrag.version}-${String(p.id)}-${marke}`, personId: p.id, art: STANDARD_ART,
    titel: "Vier-Augen-Prinzip bei der Lohnabrechnung geändert", text, ziel: "betrieb", quelle: undefined }));
  return { ereignis: eintrag, mitteilungen: neu.length, widerruf, neueRegel, mandant: { ...m,
    nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...neu],
    einstellungen: { ...ein, lohnFreigabeStandard: neuStd } } };
}

/* ==========================================================================
   Rücksicherung des ganzen Datenbestands auf einen Stand vor einer Aktivierung (W52-Review MITTEL, weiter gültig).
   Die Quittung (Antwort der Änderung, signiert mit einem aus CENTRIC_PFEFFER abgeleiteten Schlüssel) belegt Betrieb, Raum,
   Wirkungsmonat und Zeitpunkt der Aktivierung. Mit ihr stellt der Betreiber den Schutz wieder her — nur in Richtung Schutz.
   ========================================================================== */
const QUITTUNG_FELDER = ["mandantId", "raum", "ab", "eingefuehrtAm"];
const quittungSchluesselFuer = (pfeffer) => createHmac("sha256", pfeffer).update("lohn-standard-quittung-v1").digest();
const quittungInhalt = (q) => QUITTUNG_FELDER.map((k) => `${k}=${String(q[k])}`).join("|");
const signieren = (q, pfeffer = process.env.CENTRIC_PFEFFER || "") => createHmac("sha256", quittungSchluesselFuer(pfeffer)).update(quittungInhalt(q)).digest("hex");

/** Quittung einer Aktivierung (ohne Personenbezug). @param {{mandantId: any, raum: string, ab: string, eingefuehrtAm: string}} q */
export function quittungAusstellen(q) {
  if (!process.env.CENTRIC_PFEFFER) throw new Error("CENTRIC_PFEFFER fehlt");
  const k = { mandantId: q.mandantId, raum: q.raum, ab: q.ab, eingefuehrtAm: q.eingefuehrtAm };
  return { ...k, signatur: signieren(k) };
}
/** Der Monat (JJJJ-MM, Berlin) ab dem eine Regel wirkt — für die Quittung. @param {{wirksamAb: string}} regel */
export const quittungMonat = (regel) => new Date(regel.wirksamAb).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 7);
/** Prüft eine Quittung gegen Betrieb und Raum; null, wenn sie nicht passt.
 *  Im OP-13-PR-3-Übergang (`CENTRIC_PFEFFER_ALT` explizit gesetzt) wird rein lesend auch der Alt-Pfeffer akzeptiert.
 *  @param {any} q @param {any} m @param {string} raum */
function quittungPruefen(q, m, raum) {
  if (!process.env.CENTRIC_PFEFFER || !istObjekt(q) || Object.keys(q).length !== QUITTUNG_FELDER.length + 1) return null;
  if (!QUITTUNG_FELDER.every((k) => typeof q[k] === "string" || (k === "mandantId" && typeof q[k] === "number")) || typeof q.signatur !== "string") return null;
  if (!/^[0-9a-f]{64}$/.test(q.signatur) || !MONAT.test(q.ab) || !Number.isFinite(Date.parse(q.eingefuehrtAm))) return null;
  if (String(q.mandantId) !== String(m.id) || q.raum !== raum) return null;
  return hmacMitUebergang(q.signatur, (pfeffer) => signieren(q, pfeffer)).ok ? q : null;
}
/**
 * Wiederherstellung nach dem Zurückspielen (rein bis auf das Widerrufbuch, das daten.mjs vorher lädt).
 * @param {any} m @param {any} r Rumpf { wiederherstellen: Quittung } @param {string} raum @param {Date} jetzt @param {string} heute
 * @returns {{ status: number, code?: string, grund: string } | { mandant: any, ereignis: any, mitteilungen: number }}
 */
export function standardWiederherstellen(m, r, raum, jetzt, heute) {
  const x = istObjekt(r) ? r : {};
  if (!Object.keys(x).every((k) => k === "wiederherstellen" || (k === "bestaetigt" && x.bestaetigt === true))
    || !tagGueltig(heute) || !(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Angaben: wiederherstellen (die Quittung der Aktivierung), optional bestaetigt: true." };
  const q = quittungPruefen(x.wiederherstellen, m, raum);
  if (!q) return { status: 409, code: "STANDARD_QUITTUNG", grund: "Die Quittung passt nicht zu diesem Betrieb oder ist nicht echt." };
  /* Ist das Widerrufbuch jünger als die Aktivierung, weiß es von einer späteren Rücknahme nichts — dann nur mit ausdrücklicher
     Bestätigung des Betreibers (Abgleich mit betrieb-protokoll.log, RESTORE-ANLEITUNG). */
  const bs = buchStand();
  if (!bs) return { status: 503, grund: "Das Widerrufbuch ist nicht nutzbar. Nichts geändert." };
  if (!(Date.parse(String(bs.angelegt)) <= Date.parse(q.eingefuehrtAm)) && x.bestaetigt !== true)
    return { status: 409, code: "STANDARD_BUCH_NEU",
      grund: "Das Widerrufbuch ist jünger als diese Aktivierung (Hostverlust?) — eine spätere Rücknahme ist nicht nachweisbar. Nach Abgleich mit dem Betriebsprotokoll mit bestaetigt: true wiederholen." };
  if (widerrufen(widerrufPruefwert(["standard", raum, m.id, q.eingefuehrtAm])))
    return { status: 409, code: "STANDARD_ZURUECKGENOMMEN", grund: "Diese Aktivierung wurde später beendet oder zurückgenommen — sie kommt mit der alten Quittung nicht wieder." };
  const ms = jetzt.getTime();
  const liste = regelListe(m);
  if (lohnRegelJetzt(m, jetzt).aktiv || liste.some((e) => e.wirksamAbMs > ms && e.aktiv))
    return { status: 409, code: "STANDARD_SCHON_EINGEFUEHRT", grund: "Im Betrieb ist das Vier-Augen-Prinzip schon aktiviert oder vorgemerkt." };
  if (liste.length >= REGELN_MAX) return { status: 409, grund: "Die Liste der Einstellungen ist voll." };
  const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const std = istObjekt(ein.lohnFreigabeStandard) ? ein.lohnFreigabeStandard : {};
  const protokoll = protokollListe(m);
  const version = Math.max(0, ...liste.map((e) => e.version), ...protokoll.map((p) => (Number.isInteger(p.version) ? p.version : 0))) + 1;
  const am = jetzt.toISOString();
  const monatsBeginn = berlinTagBeginnMs(`${q.ab}-01`);
  const letzte = liste.reduce((a, e) => Math.max(a, e.wirksamAbMs), 0);
  const wirksamAb = new Date(Math.max(Number.isFinite(monatsBeginn) ? monatsBeginn : ms, letzte + 1)).toISOString();
  const von = { personId: null, name: "Betreiber (Wiederherstellung)" };
  const neueRegel = { version, aktiv: true, wirksam: "wiederhergestellt", ab: q.ab, wirksamAb, am: q.eingefuehrtAm, von };
  const ereignis = { am, aktion: "eingefuehrt", von, alt: false, neu: true, wirksam: "wiederhergestellt", ab: q.ab, wirksamAb, version };
  const { ab: _ab, eingefuehrtAm: _ea, von: _v, zurueckgenommen: _z, regeln: _r, protokoll: _p, schema: _s, ...rest } = std; // eslint-disable-line no-unused-vars
  const neuStd = { ...rest, schema: 2, regeln: [...liste.map(({ wirksamAbMs: _ms, ...e }) => e), neueRegel], // eslint-disable-line no-unused-vars
    protokoll: [...protokoll, ereignis].slice(-PROTOKOLL_MAX) };
  const text = `Nach einer Wiederherstellung des Datenbestands gilt das Vier-Augen-Prinzip bei der Lohnabrechnung weiter (ab ${monatText(q.ab)}).`;
  const neu = (Array.isArray(m.personen) ? m.personen : [])
    .filter((p) => personAktiv(p, heute) && p.rolle === "leitung" && p.id !== undefined && p.id !== null)
    .map((p) => servermitteilung({ id: `n-lohnstd-${version}-w-${String(p.id)}-${am.replace(/[^0-9]/g, "")}`, personId: p.id, art: STANDARD_ART,
      titel: "Vier-Augen-Prinzip bei der Lohnabrechnung wiederhergestellt", text, ziel: "betrieb", quelle: undefined }));
  return { ereignis, mitteilungen: neu.length, mandant: { ...m,
    nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...neu],
    einstellungen: { ...ein, lohnFreigabeStandard: neuStd } } };
}
