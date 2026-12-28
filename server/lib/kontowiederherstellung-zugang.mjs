/* ==========================================================================
   KONTOWIEDERHERSTELLUNG ÜBER DEN ZUGANGSCODE (WR-3)

   Die Verlust-Schnittstelle für Zugangscodes der Rollen mit zweitem Faktor
   (Leitung, Planung, Kunde; SI-P4). Alles läuft über /api/anmelden mit dem
   Zugangscode als erstem Faktor — es gibt keinen neuen Endpunkt und keine
   Sitzung aus diesem Weg:

     { zugangscode, zweifaktorAktion: "verlust-melden" }
         Träger: Fall eröffnen (Gerät und Codes verloren). Alle Sitzungen des
         Zugangs enden. → { ok, fall, gueltigBis }
     { zugangscode, zweifaktorAktion: "verlust-zurueckziehen" }
         Träger: den laufenden Fall zurückziehen.
     { zugangscode, zweifaktorAktion: "verlust-freigeben", zweifaktor, fall, verfahren[, aktenzeichen] }
     { zugangscode, zweifaktorAktion: "verlust-ablehnen",  zweifaktor, fall, grund }
         Freigebende Leitung desselben Betriebs: eigener Zugangscode UND ein
         frischer Code aus der eigenen App (kein Wiederherstellungscode, kein
         Nachweis; derselbe Zeitschritt gilt nie zweimal). Die zweite
         Freigabe gibt das Abschlusstoken genau einmal zurück (15 min).
     { zugangscode, zweifaktorAktion: "verlust-einloesen", freigabe }
         Träger: Token einlösen → eine NEUE AUSSTEHENDE Einrichtung (Geheimnis
         genau einmal). Danach wie immer „bestaetigen" mit dem ersten Code,
         dann die gewöhnliche Anmeldung mit Code aus der App. Das Token
         ergibt nie eine Sitzung.

   Nicht hier: Betreibercodes (403 „gesperrt", WR-BETREIBER/WR-4), Konten mit
   E-Mail und Passwort (WR-9), ein Betreiberprozess für Betriebe mit weniger
   als zwei geeigneten Leitungen (D8, gesperrt) — es gibt keine Stelle, an
   der der Betreiber freigeben könnte.

   Antworten ohne Auskunft: Jede abgewiesene Freigabe — unbekannter,
   fremder, abgelaufener Fall, falsche Rolle, Selbstfreigabe, fehlende
   Unabhängigkeit — antwortet gleich (403 „nein", nach fester Wartezeit).
   Jedes nicht eingelöste Token ebenso (401 „falsch"). Gebremst wird jede
   Aktion (GRENZEN.verlust bzw. GRENZEN.zweifaktor für den Code aus der App,
   je Zugang und je Herkunft, fail-closed). Protokolliert werden Fall,
   Ereignis und pseudonyme Kennungen — nie Token, Geheimnis, Namen.
   ========================================================================== */

import { erstanmeldefristVersaeumt } from "./codes.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { kontoLesenStreng, alleKontenStreng } from "./konten.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { wirksameRolle, einheitAm } from "./rechte.mjs";
import { betriebMitKennung, bindungGilt } from "./betriebsfolge.mjs";
import { bremse, entlasten, protokoll, zuVielAntwort, GRENZEN } from "./schutz.mjs";
import { zweifaktorStand, zweifaktorPruefen, zweifaktorNachVerlustNeu, abloesebuchWirksam, faktorEpoche } from "./zweifaktor.mjs";
import { z10Sicherungsnachweis } from "./widerrufbuchsicherung.mjs";
import { kanaeleDesTraegers, kanalNamen, verlustBenachrichtigen, vertragsKanal } from "./verlustbenachrichtigung.mjs";
import { fallEroeffnen, fallFreigeben, fallAblehnen, fallZurueckziehen, fallEinloesen, laufenderFall, fallZustellungVermerken,
  fallKennungLesen, VERFAHREN, ABLEHNUNGSGRUENDE, AKTENZEICHEN_MUSTER, FREIGABE_ROLLE, VERTRETUNG_ROLLE,
  vertretungenErlaubt } from "./kontowiederherstellung.mjs";
import { benennungLesen, benennungWirksamPruefen, vertretungsPerson, vertragsadresse, rueckrufwegLesen, rueckrufwegGeeignet }
  from "./kontowiederherstellung-vertretung.mjs";
import { kontowiederherstellungVertretungSchalter } from "./schalter.mjs";

/**
 * Ist der Verlustweg freigeschaltet? Nur mit CENTRIC_KONTOWIEDERHERSTELLUNG=1 (jeder andere Wert: aus) UND
 * CENTRIC_ABLOESEBUCH=true (genau `true`; Betreiberentscheidung 03.12.2026 abends, E7-1: ohne wirksames Ablösebuch
 * lebte der ersetzte Faktor nach einem Rücksprung wieder auf — Z10 schließt dann, fail-closed). Ob das Buch zudem
 * gebunden und prüfbar ist, prüft verlustAktion bei jedem Aufruf (abloesebuchWirksam). Die produktive Aktivierung ist
 * eine eigene Betreiberfreigabe (KONTO-WIEDERHERSTELLUNG.md, Kopf und J; WR-3-NACHWEIS Abschnitte 10–12) — deshalb
 * gebaut, aber gesperrt ausgeliefert. Wird bei jedem Aufruf gelesen.
 * @param {Record<string, string|undefined>} [env]
 */
export const verlustwegAn = (env = process.env) => String(env.CENTRIC_KONTOWIEDERHERSTELLUNG || "").trim() === "1"
  && env.CENTRIC_ABLOESEBUCH === "true";

/**
 * E7-W: Ist die hinterlegte Vertretung freigeschaltet? Nur mit CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true (genau)
 * UND dem Verlustweg selbst. Aus: der Weg verhält sich wie vor E7-W (Rolle `freigabe` unbekannt, Fälle wie bisher).
 * @param {Record<string, string|undefined>} [env]
 */
export const vertretungswegAn = (env = process.env) => verlustwegAn(env) && kontowiederherstellungVertretungSchalter(env);

/**
 * E7-W Zählung: freigabeberechtigte Leitungen des Betriebs AUSSER dem Träger, aus dem gespeicherten Bestand. Gezählt
 * wird jede Person mit Rolle Leitung, die nicht anonymisiert ist — auch ohne Zugang oder Faktor (fail-closed: eher zu
 * viele, dann zählt die Vertretung nicht). Betrieb nicht eindeutig: NaN (die Vertretung zählt nicht).
 * @param {any} bestand @param {{mandantId: string, betrieb: number, person: string}} t
 */
export function leitungenAusserTraeger(bestand, t) {
  const p = leitungsPersonen(bestand, t);
  return p ? p.size : NaN;
}
/** Die Personen hinter leitungenAusserTraeger (Menge der Kennungen) oder null. */
function leitungsPersonen(bestand, t) {
  const m = betriebMitKennung(bestand, t.mandantId);
  if (!m || !Array.isArray(m.personen)) return null;
  return new Set(m.personen.filter((p) => p && p.rolle === FREIGABE_ROLLE && p.anonym !== true
    && String(p.id) !== String(t.person)).map((p) => String(p.id)));
}

/**
 * L1 (Review E7-W): die Personen hinter den Zugangscodes des Betriebs, die nach DERSELBEN Regel freigeben dürften wie
 * in nochGueltigFuer — nicht gesperrt, nicht abgelaufen, mit Person, an diesen Raum, Betrieb und Mandanten gebunden,
 * wirksame Rolle Leitung (die auf die Coderolle zurückfällt, wenn die Person fehlt). Ohne den Träger. Rein.
 * @param {Record<string, any>} konten @param {any} bestand
 * @param {{raum: string, mandantId: string, betrieb: number, person: string}} t @param {number} ms
 * @returns {Set<string>}
 */
const laeuftAbVorbei = (wert, ms) => {
  if (!wert) return false;
  const s = String(wert);
  const abMs = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T23:59:59.999Z`) : Date.parse(s);
  return !Number.isFinite(abMs) || abMs < ms;
};

function leitungscodePersonen(konten, bestand, t, ms) {
  const aus = new Set();
  for (const e of Object.values(konten || {})) {
    if (!e || typeof e !== "object" || e.gesperrt || e.rolle === "betreiber" || e.rolle === VERTRETUNG_ROLLE) continue;
    if (e.bestand !== t.raum || leer(e.person) || String(e.person) === String(t.person)) continue;
    if (laeuftAbVorbei(e.laeuftAb, ms) || erstanmeldefristVersaeumt(e, ms)) continue;
    const b = codeBindung(bestand, e);
    if (!b.ok || leer(b.mandantId) || String(b.mandantId) !== String(t.mandantId)) continue;
    const rolle = wirksameRolle({ rolle: e.rolle, person: e.person, betrieb: b.betrieb, mandantId: b.mandantId }, bestand);
    if (rolle === FREIGABE_ROLLE) aus.add(String(e.person));
  }
  return aus;
}
/** Zahl der Personen aus leitungscodePersonen (für Prüfungen). */
export const leitungscodesAusserTraeger = (konten, bestand, t, ms = Date.now()) =>
  leitungscodePersonen(konten, bestand, t, ms).size;

/**
 * E7-W Zählung n für die Zählregel, frisch aus der Ablage: die Vereinigung aus Leitungen im Bestand
 * (leitungenAusserTraeger) und Personen mit freigabeberechtigtem Code (leitungscodesAusserTraeger) — so kann eine
 * Leitung, deren Person entfernt oder anonymisiert wurde, deren Code aber noch freigibt, n nicht senken (fail-closed:
 * eher zu viele). Betrieb nicht eindeutig: NaN. Ein Lesefehler wirft.
 * @param {any} store @param {{raum: string, mandantId: string, betrieb: number, person: string}} t @param {number} ms
 */
export async function leitungenZaehlen(store, t, ms) {
  const g = await bestandLesenStreng(store, t.raum);
  const bestand = g && g.bestand;
  const personen = leitungsPersonen(bestand, t);
  if (!personen) return NaN;
  for (const p of leitungscodePersonen(await alleKontenStreng(store), bestand, t, ms)) personen.add(p);
  return personen.size;
}

/** Die Aktionen dieses Wegs (zweifaktorAktion). */
export const VERLUST_AKTIONEN = Object.freeze(["verlust-melden", "verlust-zurueckziehen", "verlust-freigeben",
  "verlust-ablehnen", "verlust-einloesen"]);

const json = (d, status = 200) => new Response(JSON.stringify(d), { status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const nichtPruefbar = () => json({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
  + "Bitte später erneut versuchen." }, 503);
const warten = () => new Promise((r) => setTimeout(r, 400));
export const NEIN = { fehler: "Diese Freigabe ist nicht möglich.", verlust: "nein" };
const FALSCH = { fehler: "Die Freigabe stimmt nicht oder gilt nicht mehr.", verlust: "falsch" };
const leer = (v) => v === null || v === undefined || v === "";

/** Heute als JJJJ-MM-TT im Betriebsdatum (Europe/Berlin, wie die übrigen Tagesregeln; L1 Review #191). */
const heute = (ms) => heuteBerlin(new Date(ms));

/** Personalnummer vergleichbar machen: getrimmt, Großschreibung; als Prüfsumme für den zeitkonstanten Vergleich. */
const pnSumme = (v) => createHash("sha256").update(`pn|${String(v ?? "").trim().toUpperCase()}`).digest();
/** Höchstlänge einer eingegebenen Personalnummer (Form, keine Auskunft). */
export const PN_MAX = 40;

/**
 * Die Einheiten eines Zugangs: am Code (`einheit`/`gruppe`) und der Person heute. Betriebsweit („ALLE", leer) fällt
 * weg. Ein unlesbarer Bestand ist kein „keine Einheit" — der Aufrufer bekommt ihn nur gelesen.
 * W246: Der Betrieb kommt allein aus der Kennung (`mandantId`), nie aus der gespeicherten Stelle.
 * @param {any} eintrag @param {any} bestand @param {string|null|undefined} mandantId @param {number} ms
 */
function einheitenVon(eintrag, bestand, mandantId, ms) {
  const aus = new Set();
  const c = eintrag ? (eintrag.einheit ?? eintrag.gruppe ?? null) : null;
  if (!leer(c) && c !== "ALLE") aus.add(String(c));
  if (eintrag && !leer(eintrag.person)) {
    const m = betriebMitKennung(bestand, mandantId);
    const p = m && Array.isArray(m.personen) ? m.personen.find((x) => x && String(x.id) === String(eintrag.person)) : null;
    const e = p ? einheitAm(p, heute(ms)) : null;
    if (!leer(e) && e !== "ALLE") aus.add(String(e));
  }
  return [...aus];
}

/**
 * Den Handelnden (Träger oder Freigebender) aus dem Anmeldeweg beschreiben.
 * @param {any} kontext  aus funktionen/daten.mjs: { eintrag, bestand, mandantId, rolleWirksam, codeSchluessel, kontoSchluessel }
 * @param {number} ms
 */
function handelnder(kontext, ms) {
  const e = kontext.eintrag || {};
  /* E7-W: Die Vertretung steht nicht im Dienstplan — ihre Person ist die Benennung (eine je Zugang), ohne Einheit. */
  if (e.rolle === VERTRETUNG_ROLLE) {
    return { kennung: kontext.codeSchluessel, schluessel: kontext.kontoSchluessel || kontext.codeSchluessel,
      person: typeof e.vertretung === "string" && e.vertretung ? vertretungsPerson(e.vertretung) : null, raum: e.bestand,
      mandantId: kontext.mandantId || null, betrieb: Number(e.betrieb ?? 0), rolle: VERTRETUNG_ROLLE, einheiten: [] };
  }
  return { kennung: kontext.codeSchluessel, schluessel: kontext.kontoSchluessel || kontext.codeSchluessel,
    person: leer(e.person) ? null : String(e.person), raum: e.bestand, mandantId: kontext.mandantId || null,
    betrieb: Number(e.betrieb ?? 0), rolle: kontext.rolleWirksam, einheiten: einheitenVon(e, kontext.bestand, kontext.mandantId, ms) };
}

/**
 * E7-W: Gilt die Vertretung (Zugang der Rolle `freigabe`) noch? Schalter an, Zugang nutzbar, Benennung zu genau diesem
 * Zugang und Betrieb, per verifiziertem Rückruf bestätigt (der Rückrufweg JETZT noch geeignet), nicht widersprochen,
 * wirksam (72 h), Faktor aktiv. Ein Lesefehler wirft.
 * Review W46 (HOCH): meldet auch, wer benannt hat (`benanntVon`) — der Kern lässt sie nie mit dieser Person zusammen zählen.
 * @returns {Promise<false|{einheiten: string[], faktorAktiviertMs: number, vertretungWirksamAbMs: number, benanntVon: string}>}
 */
async function vertretungNochGueltig(store, faktorIdFuer, ms, fr, e) {
  if (!vertretungswegAn() || typeof e.vertretung !== "string") return false;
  if (String(fr.person) !== vertretungsPerson(e.vertretung) || e.mandantId !== fr.mandantId) return false;
  const b = await benennungLesen(store, e.vertretung);
  if (!b || b.kennung !== fr.schluessel || b.raum !== fr.raum || b.mandantId !== fr.mandantId) return false;
  /* W246: Code und Benennung aus der Zeit vor dem Entfernen des Betriebs gelten nicht (auch wieder eingefügt). */
  const g = await bestandLesenStreng(store, fr.raum);
  if (!codeBindung(g && g.bestand, e).ok || !bindungGilt(g && g.bestand, fr.mandantId, b.benanntMs)) return false;
  const ab = await benennungWirksamPruefen(store, b, ms, await faktorEpoche());
  if (ab === null) return false;
  const fid = faktorIdFuer(fr.kennung);
  const st = await zweifaktorStand(store, fid);
  if (!st.aktiv) return false;
  if (typeof b.von !== "string" || !b.von) return false;
  return { einheiten: [], faktorAktiviertMs: st.aktiviertMs, vertretungWirksamAbMs: ab, benanntVon: b.von };
}

/**
 * Gilt eine frühere Freigabe noch (J.2f)? Frisch aus der Ablage: Zugang vorhanden, nicht gesperrt, nicht abgelaufen,
 * derselbe Raum und dieselbe Person, Betriebsbindung zum selben Mandanten, wirksame Rolle Leitung, Faktor aktiv, kein
 * eigener laufender Verlustfall. Ein Lesefehler wirft (→ 503, nichts geschrieben).
 * @param {any} store @param {(s: string) => string} faktorIdFuer @param {number} ms
 */
const nochGueltigFuer = (store, faktorIdFuer, ms) => async (fr) => {
  const e = await kontoLesenStreng(store, fr.schluessel);
  if (!e || e.gesperrt || e.rolle === "betreiber" || e.bestand !== fr.raum) return false;
  if (laeuftAbVorbei(e.laeuftAb, ms)) return false;
  if (e.rolle === VERTRETUNG_ROLLE || fr.rolle === VERTRETUNG_ROLLE)
    return e.rolle === fr.rolle ? vertretungNochGueltig(store, faktorIdFuer, ms, fr, e) : false;
  if (leer(e.person) || String(e.person) !== String(fr.person)) return false;
  const g = await bestandLesenStreng(store, fr.raum);
  const b = codeBindung(g && g.bestand, e);
  if (!b.ok || leer(b.mandantId) || b.mandantId !== fr.mandantId) return false;
  const rolle = wirksameRolle({ rolle: e.rolle, person: e.person ?? null, betrieb: b.betrieb,
    mandantId: b.mandantId }, g && g.bestand);
  if (rolle !== FREIGABE_ROLLE) return false;
  const fid = faktorIdFuer(fr.kennung);
  const st = await zweifaktorStand(store, fid);
  if (!st.aktiv) return false;
  if (await laufenderFall(store, fid, ms)) return false;
  /* L1: die jetzigen Einheiten (Code und Person am Betriebsdatum) für die Unabhängigkeitsprüfung.
     H1 (W6): der Zeitpunkt des JETZIGEN Faktors — neu eingerichtet nach der Eröffnung: die Freigabe verfällt. */
  return { einheiten: einheitenVon(e, g && g.bestand, b.mandantId, ms), faktorAktiviertMs: st.aktiviertMs };
};

/**
 * H1 (Review #191): Passt die von der Freigebenden eingegebene Personalnummer zur Person des Falls — frisch aus dem
 * gespeicherten Bestand (Raum, Betrieb, Mandant des Falls)? Zeitkonstant über Prüfsummen. Ohne Personalnummer im
 * Bestand: nein (fail-closed). Bei Treffer wird die Anzeige (Vor-/Nachname, Einheit) für die Antwort gemerkt.
 * @param {any} store @param {string} eingabe @param {{anzeige: any}} merk @param {number} ms
 */
const identitaetPruefer = (store, eingabe, merk, ms) => async (f) => {
  const t = f && f.traeger;
  if (!t) return false;
  const g = await bestandLesenStreng(store, t.raum);
  /* W246: Wurde der Betrieb seit der Eröffnung entfernt, gehört der Fall zu keinem Betrieb mehr. */
  const m = bindungGilt(g && g.bestand, t.mandantId, f.eroeffnetMs) ? betriebMitKennung(g.bestand, t.mandantId) : null;
  const p = m && Array.isArray(m.personen)
    ? m.personen.find((x) => x && String(x.id) === String(t.person)) : null;
  const vorhanden = !!p && !leer(p.personalnummer);
  const soll = pnSumme(vorhanden ? p.personalnummer : "\0kein-treffer");
  const gleich = timingSafeEqual(soll, pnSumme(eingabe)) && vorhanden;
  if (gleich) merk.anzeige = { vorname: p.vorname ?? null, nachname: p.nachname ?? null,
    einheit: einheitAm(p, heute(ms)) ?? null };
  return gleich;
};

/**
 * Bremse für die Kennungen einer Aktion. null = weiter.
 * @param {string} art @param {string[]} kennungen @param {string} k
 */
/** I-2: Fälle aus der Zeit vor G-3 tragen keinen Vermerk, ob die Nachricht angenommen wurde. */
const ALTFALL_HINWEIS = "Dieser Antrag wurde eröffnet, bevor angenommene Benachrichtigungen vermerkt wurden. Für ihn ist die "
  + "Prüfart „schriftlich“ nicht mehr möglich — bitte persönlich oder per Rückruf prüfen.";

async function bremsen(art, kennungen, k) {
  for (const kk of kennungen) {
    const b = await bremse(art, kk);
    if (!b.frei) { await protokoll("zweifaktor", k, "gebremst", b.grund); return zuVielAntwort(b.wartet); }
    if (b.fehler && GRENZEN[art] && GRENZEN[art].failClosed) return nichtPruefbar();
  }
  return null;
}
const entlastenAlle = async (art, kennungen) => { for (const kk of kennungen) await entlasten(art, kk); };

/**
 * Eine Verlust-Aktion für einen bereits als gültig erkannten Zugangscode ausführen. Immer mit Antwort; nie eine Sitzung.
 * @param {{store: any, k: string, rumpf: any, aktion: string, id: string, vermerk: boolean, stand: any,
 *   kontext: any, name: string, sitzungenBeenden: () => Promise<{beendet: number, fehler: number}>,
 *   codeRichtig: () => Promise<void>, faktorIdFuer: (s: string) => string, zfKennungen?: string[], ms?: number}} a
 * @returns {Promise<Response>}
 */
export async function verlustAktion({ store, k, rumpf, aktion, id, vermerk, stand, kontext, name, sitzungenBeenden,
  codeRichtig, faktorIdFuer, zfKennungen, ms = Date.now() }) {
  /* Betreibercodes und Verwalterschlüssel: nicht über diesen Weg (J.1, F.1; Betreiberprozess D8 gesperrt). */
  if (!vermerk || !kontext) {
    await protokoll("zweifaktor", k, "abgewiesen", "Verlust · Betreiber gesperrt");
    return json({ fehler: "Für diesen Zugang gibt es keinen Verlustweg über das Netz.", zweifaktor: "gesperrt" }, 403);
  }
  const nichtFrei = () => json({ fehler: "Der Verlustweg ist auf diesem Server nicht freigeschaltet. Bitte an die "
    + "Organisationsleitung wenden.", zweifaktor: "gesperrt" }, 403);
  if (!verlustwegAn()) {
    await protokoll("zweifaktor", k, "abgewiesen", "Verlust · nicht freigeschaltet");
    return nichtFrei();
  }
  /* Z10 (W27): nur mit WIRKSAMEM Ablösebuch — nicht gebunden: wie aus (403); nicht prüfbar (fehlt, Siegel,
     Rücksprung, Sicherungsstatus): 503. Vor jeder Wirkung, also auch bevor ein Fall Sitzungen beendet. */
  let buch;
  try { buch = await abloesebuchWirksam(store); } catch { buch = "buch"; }
  if (buch !== "ok") {
    await protokoll("zweifaktor", k, buch === "aus" ? "abgewiesen" : "fehler", `Verlust · Ablösebuch ${buch === "aus"
      ? "nicht wirksam" : "nicht prüfbar"}`);
    return buch === "aus" ? nichtFrei() : nichtPruefbar();
  }
  /* W51 (Betreiberentscheidung 04.12. Nr. 3): nur mit wirksamer, GEPRÜFTER Widerrufbuch-Sicherung — fehlt ein Status
     des Jobs oder der Probe oder widerspricht er sich: 503, fail-closed. Ebenfalls vor jeder Wirkung. */
  let nachweis;
  try { nachweis = await z10Sicherungsnachweis(); } catch { nachweis = { ok: false, grund: "status-fehlt" }; }
  if (!nachweis.ok) {
    await protokoll("zweifaktor", k, "fehler", `Verlust · Sicherungsnachweis ${"grund" in nachweis ? nachweis.grund : "?"}`);
    return nichtPruefbar();
  }
  const id16 = id.slice(0, 16);
  const pseud = `r:${id16}`;
  try {
    if (aktion === "verlust-melden") return await melden();
    if (aktion === "verlust-zurueckziehen") return await zurueckziehen();
    if (aktion === "verlust-freigeben" || aktion === "verlust-ablehnen") return await freigeben(aktion === "verlust-ablehnen");
    if (aktion === "verlust-einloesen") return await einloesen();
  } catch {
    await protokoll("zweifaktor", k, "fehler", `Verlust · ${aktion} · Ablage`);
    return nichtPruefbar();
  }
  return json({ fehler: "Unbekannte Aktion." }, 400);

  async function melden() {
    const gebremst = await bremsen("verlust", [`vl:${id16}`, `vlh:${k}`], k); if (gebremst) return gebremst;
    /* Ein Fall setzt einen Faktor voraus (aktiv, oder eine abgelaufene Einrichtung aus einem früheren Fall). */
    if (!(stand.aktiv || (stand.ausVerlust && !stand.ausstehend)) || !stand.faktorKennung) {
      await protokoll("zweifaktor", k, "abgewiesen", "Verlust · kein Faktor");
      return json({ fehler: stand.ausstehend ? "Eine Einrichtung ist begonnen; bitte mit dem Code aus der App bestätigen."
        : "Für diesen Zugang ist kein zweiter Faktor eingerichtet.", zweifaktor: stand.ausstehend ? "ausstehend" : "nicht-aktiv" }, 409);
    }
    const t = handelnder(kontext, ms);
    /* E7-W: Die Vertretung meldet keinen eigenen Fall — verliert sie ihren Faktor, wird neu benannt. */
    if (t.rolle === VERTRETUNG_ROLLE) {
      await protokoll("zweifaktor", k, "abgewiesen", "Verlust · Vertretung meldet keinen Fall");
      return json(NEIN, 403);
    }
    if (leer(t.person) || leer(t.mandantId) || leer(t.raum)) {
      /* Ohne Personenbezug lässt sich „keine Selbstfreigabe" nicht prüfen (J.2a/b) — kein Fall (fail-closed). */
      await protokoll("zweifaktor", k, "abgewiesen", "Verlust · ohne Person oder Betrieb");
      return json({ fehler: "Für diesen Zugang ist der Weg über zwei Freigaben nicht möglich. Bitte an die "
        + "Organisationsleitung wenden.", verlust: "nicht-moeglich" }, 409);
    }
    /* I.11 (W6): Kanäle des Trägers VOR der Eröffnung bestimmen; sie stehen im Fall. Keiner: der Fall wird trotzdem
       eröffnet (verlustbenachrichtigung.mjs, Begründung dort), vermerkt und den Freigebenden gezeigt. */
    const kanaele = await kanaeleDesTraegers(store, { raum: t.raum, mandantId: t.mandantId, betrieb: t.betrieb, person: t.person });
    /* E7-W: Weniger als zwei Leitungen außer dem Träger (Schalter an) → Vertretungsfall (48 h, Freigabe frühestens nach
       24 h, Nachricht auch an die Vertragsadresse). Gezählt frisch aus Bestand und Codes (L1, leitungenZaehlen). */
    let vertretungsfall = false;
    /** @type {string|null} */
    let vertragsAn = null;
    if (vertretungswegAn()) {
      const n = await leitungenZaehlen(store, { raum: t.raum, mandantId: t.mandantId, betrieb: t.betrieb, person: t.person }, ms);
      vertretungsfall = vertretungenErlaubt(n) > 0;
      if (vertretungsfall) {
        const g = await bestandLesenStreng(store, t.raum);
        vertragsAn = vertragsadresse(betriebMitKennung(g && g.bestand, t.mandantId));
      }
    }
    /* M1 (Review #191): erst eröffnen, dann Sitzungen beenden — ein Aufruf, der keinen Fall eröffnet (offen,
       gesperrt, Epoche), beendet keine Sitzung. */
    const r = /** @type {any} */ (await fallEroeffnen(store, { traeger: { id, kennung: t.kennung, schluessel: t.schluessel, person: t.person,
      raum: t.raum, mandantId: t.mandantId, betrieb: t.betrieb, rolle: t.rolle }, faktorKennung: stand.faktorKennung, ms,
      benachrichtigung: kanalNamen(kanaele), ...(vertretungsfall ? { vertretung: true } : {}) }));
    if (!r.ok) {
      if (r.grund === "epoche" || r.grund === "buch") return nichtPruefbar();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · Eröffnung · ${r.grund}`);
      if (r.grund === "offen") return json({ fehler: "Für diesen Zugang läuft bereits ein Fall.", verlust: "offen" }, 409);
      if (r.grund === "gesperrt") return json({ fehler: "Nach einer Ablehnung ist ein neuer Fall erst später möglich.",
        verlust: "gesperrt" }, 409);
      return json({ fehler: "Für diesen Zugang ist der Weg über zwei Freigaben nicht möglich.", verlust: "nicht-moeglich" }, 409);
    }
    const beendet = await sitzungenBeenden();
    if (beendet.fehler) {
      /* Nicht alle Sitzungen beendet: den eben eröffneten Fall wieder zurückziehen (fail-closed, kein halber Fall). */
      await fallZurueckziehen(store, { traegerId: id, ms }).catch(() => {});
      await protokoll("zweifaktor", k, "fehler", `Verlust · Fall ${r.fall} zurückgenommen, Sitzungen nicht alle beendet`);
      return json({ fehler: "Bisherige Sitzungen dieses Zugangs ließen sich nicht alle beenden — es wurde kein Fall "
        + "eröffnet. Bitte erneut versuchen.", zweifaktor: "sitzungen" }, 503);
    }
    await codeRichtig();
    const kn = kanalNamen(kanaele);
    /* G-3: Erst eine echte Zustellung (kein Trockenlauf, kein Fehler) gilt als Benachrichtigung — sie steht im Fall. */
    verlustBenachrichtigen(kanaele, "eroeffnet", r.fall, {
      zugestellt: (kanal) => fallZustellungVermerken(store, { traegerId: id, fall: r.fall, kanaele: kanal }) });
    /* E7-W: Im Vertretungsfall erfährt es auch die Vertragsadresse (eigener Text, ohne Link, Token oder Code) — W53:
       nur als bestätigte Kontoadresse im Betrieb (vertragsKanal), über denselben Versandweg wie der Träger. */
    const vertragsKanaele = await vertragsKanal(store, { raum: t.raum, mandantId: t.mandantId, betrieb: t.betrieb }, vertragsAn);
    if (vertragsKanaele.mail.length) verlustBenachrichtigen(vertragsKanaele, "vertretungsfall", r.fall);
    await protokoll("zweifaktor", k, "warnung", `Verlust · Fall eröffnet ${r.fall} · ${pseud} · `
      + `${beendet.beendet} Sitzungen beendet · ${kn.length ? `benachrichtigt über ${kn.join("+")}` : "ohne Benachrichtigung (kein Kanal)"}`
      + `${vertretungsfall ? ` · Vertretungsfall${vertragsKanaele.mail.length ? " · Vertragsadresse benachrichtigt"
        : vertragsAn ? " · Vertragsadresse nicht bestätigt, nicht benachrichtigt" : " · ohne Vertragsadresse"}` : ""}`);
    if (vertretungsfall) return json({ ok: true, fall: r.fall, gueltigBis: new Date(r.bisMs).toISOString(), vertretung: true,
      hinweis: "Zwei Freigaben sind nötig: die Leitung dieses Betriebs und die hinterlegte Vertretung (oder zwei Vertretungen, "
        + "wenn es keine weitere Leitung gibt), jede mit einem frischen Code aus ihrer App. Freigegeben wird frühestens 24 Stunden "
        + "nach der Eröffnung. Das Abschlusstoken gilt 15 Minuten. Der Fall endet nach 48 Stunden." });
    return json({ ok: true, fall: r.fall, gueltigBis: new Date(r.bisMs).toISOString(),
      hinweis: "Zwei Leitungen dieses Betriebs müssen den Fall freigeben, jede mit einem frischen Code aus ihrer App. "
        + "Das Ergebnis ist ein Abschlusstoken, das 15 Minuten gilt und persönlich übergeben wird. Der Fall endet nach 24 Stunden." });
  }

  async function zurueckziehen() {
    /* M1: eigener Zähler — der Eröffnungszähler (vl:) sperrt den Rückzug des Trägers nie. Nach Erfolg entlastet. */
    const kennungenZ = [`vz:${id16}`, `vzh:${k}`];
    const gebremst = await bremsen("verlust", kennungenZ, k); if (gebremst) return gebremst;
    const r = await fallZurueckziehen(store, { traegerId: id, ms });
    await entlastenAlle("verlust", kennungenZ);
    await codeRichtig();
    if (r.fall) await protokoll("zweifaktor", k, "warnung", `Verlust · Fall zurückgezogen ${r.fall} · ${pseud}`);
    return json({ ok: true });
  }

  async function freigeben(ablehnen) {
    const fall = fallKennungLesen(rumpf && rumpf.fall);
    const verfahren = String((rumpf && rumpf.verfahren) || "");
    const grund = String((rumpf && rumpf.grund) || "");
    const aktenzeichen = rumpf && !leer(rumpf.aktenzeichen) ? String(rumpf.aktenzeichen) : null;
    const personalnummer = rumpf && typeof rumpf.personalnummer === "string" ? rumpf.personalnummer.trim() : "";
    /* E7-W: über welchen hinterlegten Rückrufweg der Rückruf lief (nur im Vertretungsfall von Bedeutung). */
    const rueckrufweg = rumpf && typeof rumpf.rueckrufweg === "string" && rumpf.rueckrufweg.length <= 40 ? rumpf.rueckrufweg : null;
    /* Form zuerst — sie sagt nichts über einen Fall. */
    if (!fall) return json({ fehler: "Bitte die Fallkennung angeben (F-…).", verlust: "ungueltig" }, 400);
    /* H1: Die Personalnummer der geprüften Person — aus der eigenen Identitätsprüfung, nicht vom Antragsteller. */
    if (!personalnummer || personalnummer.length > PN_MAX)
      return json({ fehler: "Bitte die Personalnummer der Person angeben, deren Identität geprüft wurde.", verlust: "ungueltig" }, 400);
    if (!ablehnen && !VERFAHREN.includes(verfahren))
      return json({ fehler: `Bitte das Verfahren der Identitätsprüfung angeben: ${VERFAHREN.join(", ")}.`, verlust: "ungueltig" }, 400);
    if (!ablehnen && aktenzeichen !== null && !AKTENZEICHEN_MUSTER.test(aktenzeichen))
      return json({ fehler: "Das Aktenzeichen ist ungültig.", verlust: "ungueltig" }, 400);
    if (ablehnen && !ABLEHNUNGSGRUENDE.includes(grund))
      return json({ fehler: `Bitte einen Grund angeben: ${ABLEHNUNGSGRUENDE.join(", ")}.`, verlust: "ungueltig" }, 400);
    const code = rumpf && rumpf.zweifaktor ? String(rumpf.zweifaktor).replace(/\s/g, "") : "";
    /* W6-S1: derselbe Zähler je Faktor und je Herkunft wie bei der Anmeldung (betreiber-zweifaktor.mjs, `kennungen`) —
       ein eigener Zähler hier verdoppelte das Ratebudget für den Code aus der App, und die Freigabe ist ein Orakel
       (falsch 401, richtig 403). Ohne übergebene Kennungen: die der Anmeldung für Rollencodes (fail-closed gleich). */
    const kennungenF = Array.isArray(zfKennungen) && zfKennungen.length ? zfKennungen : [`r:${id16}`, k];
    /* Frischer Code aus der eigenen App — sechs Ziffern, nie ein Wiederherstellungscode oder Nachweis. */
    if (!/^\d{6}$/.test(code)) {
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", "Verlust · Freigabe ohne Code aus der App");
      return json({ fehler: "Dafür ist ein frischer Code aus der App nötig.", zweifaktor: "falsch" }, 401);
    }
    const gebremst = await bremsen("zweifaktor", kennungenF, k); if (gebremst) return gebremst;
    /* Selbst nicht vollständig authentifizierbar (kein aktiver Faktor) oder selbst im Verlustfall: nein. */
    if (!stand.aktiv || (await laufenderFall(store, id, ms))) {
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · ${ablehnen ? "Ablehnung" : "Freigabe"} · Freigebender ohne Faktor`);
      return json(NEIN, 403);
    }
    const p = await zweifaktorPruefen(store, id, { code, nachweisErlaubt: false, ms });
    if (!p.ok || p.art !== "totp") {
      if (p.grund === "pfeffer" || p.grund === "buch") return nichtPruefbar();
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · Freigabe · ${p.grund}`);
      return json({ fehler: p.grund === "wiederholt" ? "Dieser Code wurde schon verwendet. Bitte den nächsten abwarten."
        : "Der zweite Faktor stimmt nicht.", zweifaktor: "falsch" }, 401);
    }
    await entlastenAlle("zweifaktor", kennungenF);
    await codeRichtig();
    const kennungenV = [`vf:${id16}`, `vfh:${k}`];
    const gebremstV = await bremsen("verlust", kennungenV, k); if (gebremstV) return gebremstV;
    const w = handelnder(kontext, ms);
    const nochGueltig = nochGueltigFuer(store, faktorIdFuer, ms);
    /* Der Handelnde selbst — streng aus der Ablage (Rolle, Mandant, Faktor), nicht nur aus dem Anmeldeweg. */
    const selbst = leer(w.person) || leer(w.mandantId) ? false : await nochGueltig(w);
    if (!selbst) {
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · ${ablehnen ? "Ablehnung" : "Freigabe"} · ${pseud} · nicht berechtigt`);
      return json(NEIN, 403);
    }
    if (typeof selbst === "object") w.einheiten = selbst.einheiten;
    /* E7-W: Wirksamkeit der Benennung (für den Kern: vor der Eröffnung?). */
    if (typeof selbst === "object" && "vertretungWirksamAbMs" in selbst)
      /** @type {any} */ (w).vertretungWirksamAbMs = selbst.vertretungWirksamAbMs;
    if (typeof selbst === "object" && "benanntVon" in selbst) /** @type {any} */ (w).benanntVon = selbst.benanntVon;
    /* E7-W: Zählung nur mit Schalter — frisch aus Bestand und Codes (L1, leitungenZaehlen). Aus: null, der Kern wie bisher. */
    const vertretung = vertretungswegAn() ? { leitungen: (/** @type {any} */ f) => leitungenZaehlen(store, f.traeger, ms) } : null;
    /* E7-W (Betreiberentscheidung 03.12.2026 abends): „Rückruf" im Vertretungsfall nur über einen Rückrufweg des
       Betriebs, vor der Eröffnung hinterlegt und von einer zweiten Person bestätigt, nicht vom Träger oder der
       Freigebenden kontrolliert (angerufene Person, hinterlegt, bestätigt oder geändert). Frisch aus der Ablage. */
    const rueckrufwegPruefen = vertretungswegAn()
      ? async (/** @type {string} */ wid, /** @type {any} */ f, /** @type {any} */ fr) => {
        const weg = await rueckrufwegLesen(store, wid);
        const g = await bestandLesenStreng(store, f.traeger.raum);
        if (!weg || !bindungGilt(g && g.bestand, f.traeger.mandantId, weg.hinterlegtMs)) return false;
        return rueckrufwegGeeignet(weg, { raum: f.traeger.raum, mandantId: f.traeger.mandantId,
          vorMs: f.eroeffnetMs, ausgeschlossen: [String(f.traeger.person), String(fr.person),
            /* Nachprüfung W46 (ii): auch nicht die Person, die die Vertretung benannt hat. */
            ...(typeof fr.benanntVon === "string" && fr.benanntVon ? [fr.benanntVon] : [])], ep: await faktorEpoche() });
      }
      : null;
    /* H1 (W6): Wann wurde der Faktor der Handelnden aktiviert? Der Kern lässt nur einen zählen, der vor der Eröffnung bestand. */
    /** @type {any} */ (w).faktorAktiviertMs = stand.aktiviertMs;
    const merk = { anzeige: null };
    const identitaetPassend = identitaetPruefer(store, personalnummer, merk, ms);
    const r = /** @type {any} */ (ablehnen
      ? await fallAblehnen(store, { fall, freigebender: w, grund, ms, identitaetPassend, vertretung })
      : await fallFreigeben(store, { fall, freigebender: w, verfahren, aktenzeichen, ms, nochGueltig, identitaetPassend, vertretung,
        rueckrufweg, rueckrufwegPruefen }));
    if (!r.ok) {
      if (r.grund === "epoche") return nichtPruefbar();
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · ${ablehnen ? "Ablehnung" : "Freigabe"} · ${pseud} · ${r.grund}`);
      /* G-3: Erst nach Authentifizierung UND passender Personalnummer erreichbar — eine klare Absage verrät nichts. */
      if (r.grund === "verfahren-ohne-benachrichtigung")
        return json({ fehler: "Der Träger wurde nicht benachrichtigt (kein Mail- oder Push-Anbieter hat die Nachricht angenommen). "
          + "Dann gilt nur eine Identitätsprüfung persönlich oder per Rückruf über die hinterlegte Telefonnummer, nicht schriftlich."
          + (r.altfall ? " " + ALTFALL_HINWEIS : ""), verlust: "verfahren", ...(r.altfall ? { altfall: true } : {}) }, 403);
      /* E7-W: ebenfalls erst nach Authentifizierung UND passender Personalnummer. */
      if (r.grund === "verfahren-vertretung")
        return json({ fehler: "In einem Fall mit Vertretung gilt nur eine Identitätsprüfung persönlich oder per Rückruf, "
          + "nicht schriftlich.", verlust: "verfahren" }, 403);
      if (r.grund === "rueckruf-ohne-weg")
        return json({ fehler: "In einem Fall mit Vertretung zählt ein Rückruf nur über einen hinterlegten Rückrufweg, der vor "
          + "der Eröffnung von zwei Personen bestätigt wurde und nicht vom Träger oder von dir kontrolliert wird. Ein solcher "
          + "Weg ist nicht angegeben oder nicht vorhanden; die Identität ist dann persönlich zu prüfen.", verlust: "rueckruf-ohne-weg" }, 403);
      if (r.grund === "wartefrist")
        return json({ fehler: "Ein Fall mit Vertretung wird frühestens 24 Stunden nach der Eröffnung freigegeben. "
          + "Bitte ab dem genannten Zeitpunkt erneut freigeben.", verlust: "wartefrist",
          ab: new Date(r.abMs).toISOString() }, 403);
      return json(NEIN, 403);
    }
    await entlastenAlle("verlust", kennungenV);
    if (ablehnen) {
      await protokoll("zweifaktor", k, "warnung", `Verlust · Fall abgelehnt ${fall} · ${pseud} · ${grund}`);
      return json({ ok: true, stand: "abgelehnt", traeger: merk.anzeige });
    }
    /* G-3: die Prüfart, ohne Personendaten — das Aktenzeichen (Freitext) bleibt im Fall, nicht im Protokoll. */
    await protokoll("zweifaktor", k, "erfolg", `Verlust · Fall ${r.stand} ${fall} · ${pseud} · Prüfart ${verfahren}`
      + `${aktenzeichen ? " · Az. im Fall" : ""}`);
    /* Erst nach Authentifizierung UND passender Personalnummer: wessen Fall es ist (zur Kontrolle). */
    /* I.11: Die Freigebende erfährt, ob der Träger von der Eröffnung benachrichtigt werden konnte. */
    const ohne = r.traegerBenachrichtigt === false;
    /* I-1: „zugestellt" = vom Mail- oder Push-Anbieter angenommen, nicht „im Postfach angekommen". */
    const warnung = ohne ? "Der Träger wurde nicht benachrichtigt (weder der Mail- noch der Push-Anbieter hat eine Nachricht an ein "
      + "bestätigtes Konto oder eine Push-Anmeldung angenommen). Identität deshalb nur persönlich oder per Rückruf über die "
      + "hinterlegte Telefonnummer prüfen, nicht über eine vom Anwesenden genannte und nicht schriftlich. "
      + (r.altfall ? `${ALTFALL_HINWEIS} ` : "") : "";
    if (r.stand === "teilfreigegeben") return json({ ok: true, stand: "teilfreigegeben", traeger: merk.anzeige,
      traegerBenachrichtigt: r.traegerBenachrichtigt, ...(r.altfall ? { altfall: true } : {}), ...(ohne ? { hinweis: warnung.trim() } : {}) });
    return json({ ok: true, stand: "freigegeben", traeger: merk.anzeige, freigabe: r.token, gueltigBis: new Date(r.bisMs).toISOString(),
      traegerBenachrichtigt: r.traegerBenachrichtigt, ...(r.altfall ? { altfall: true } : {}),
      hinweis: warnung + "Das Abschlusstoken erscheint genau einmal und gilt 15 Minuten. Nach der Identitätsprüfung persönlich "
        + "oder telefonisch übergeben, nie per E-Mail allein." });
  }

  async function einloesen() {
    const kennungenE = [`ve:${id16}`, `veh:${k}`];
    const gebremst = await bremsen("verlust", kennungenE, k); if (gebremst) return gebremst;
    const r = /** @type {any} */ (await fallEinloesen(store, { traegerId: id, token: rumpf && rumpf.freigabe, faktorKennung: stand.faktorKennung,
      ms, gilt: async (f) => {
        const g = await bestandLesenStreng(store, f.traeger.raum);
        return bindungGilt(g && g.bestand, f.traeger.mandantId, f.eroeffnetMs);
      }, wirkung: async (fall) => {
        const s = await sitzungenBeenden();
        if (s.fehler) return { ok: false, fehler: "sitzungen" };
        return zweifaktorNachVerlustNeu(store, id, name || "Zugang", { erwartet: stand.faktorKennung, fall });
      } }));
    if (!r.ok) {
      if (r.grund === "epoche" || r.grund === "buch") return nichtPruefbar();
      if (r.grund === "wirkung") {
        const ungewiss = !!(r.ergebnis && r.ergebnis.ungewiss);
        await protokoll("zweifaktor", k, "fehler", `Verlust · Einlösen · Wirkung ${ungewiss ? "ungewiss" : "gescheitert"} · ${pseud}`);
        /* L2: Warf das Schreiben, kann die neue Einrichtung schon stehen (ohne dass ihr Geheimnis je ausgegeben
           wurde). Sie läuft nach 15 min ab; danach ist ein neuer Fall möglich. */
        return json({ fehler: ungewiss
          ? "Die Freigabe ist verbraucht; ob der zweite Faktor schon ersetzt wurde, ist ungewiss. Bitte nach 15 Minuten "
            + "einen neuen Fall eröffnen."
          : "Die Freigabe ist verbraucht, der zweite Faktor blieb unverändert. Bitte einen neuen Fall eröffnen.",
          verlust: ungewiss ? "ungewiss" : "gescheitert" }, 503);
      }
      await warten();
      await protokoll("zweifaktor", k, "abgewiesen", `Verlust · Einlösen · ${pseud} · ${r.grund}`);
      return json(FALSCH, 401);
    }
    await entlastenAlle("verlust", kennungenE);
    await codeRichtig();
    /* I.11: Der Faktor ist ersetzt — der Träger erfährt es über jeden Kanal (Kanäle frisch bestimmt). Ein Lesefehler hier
       nimmt das Einlösen nicht zurück (es ist geschehen); er steht im Protokoll. */
    try { const t = handelnder(kontext, ms);
      verlustBenachrichtigen(await kanaeleDesTraegers(store, { raum: t.raum, mandantId: t.mandantId, betrieb: t.betrieb,
        person: /** @type {string} */ (t.person) }), "eingeloest", r.fall); }
    catch { await protokoll("zweifaktor", k, "fehler", `Verlust · Fall ${r.fall} · Benachrichtigung nicht bestimmbar`); }
    await protokoll("zweifaktor", k, "warnung", `Verlust · Fall eingelöst ${r.fall} · ${pseud} · neue Einrichtung begonnen`);
    return json({ ok: true, geheimnis: r.ergebnis.geheimnis, otpauth: r.ergebnis.otpauth,
      hinweis: "Geheimnis und Adresse erscheinen genau einmal. In der App erfassen und innerhalb von 15 Minuten mit dem "
        + "ersten Code bestätigen (zweifaktorAktion: bestaetigen). Danach gilt die gewöhnliche Anmeldung mit Code aus der App." });
  }
}
