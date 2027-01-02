import { createHash } from "node:crypto";
import { vertragsereignisLauf } from "./vertragsereignis-lauf.mjs";
import { vertragsdatenAn } from "./schalter.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { kontaktPaar, slaLesen } from "./sla-ablage.mjs";
import { betriebstag, kalendertagEcht } from "./betriebszeit.mjs";
import { SPERR_STATUS, SPERR_UMFAENGE, sperrenAktivFuerKlasse } from "./loeschsperren.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { servermitteilung, TEXT_MAX } from "./mitteilungen.mjs";
import { kanaeleSender, kundenAdressenAusStore } from "./alarm-kanaele.mjs";
import { kuendigungsVorgangId } from "./vertragsstatus.mjs";
import { loeschfreigabePruefen, internerAlarmEmpfaengerPruefen } from "./betriebs-richtlinien.mjs";
import { sendeMail } from "./post.mjs";
import { sendePush } from "./webpush.mjs";
import {
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  eintraegeDesRaums,
  loeschbuchGeprueft,
  loeschbuchLage,
  raumBedienbar,
} from "./loeschbuch.mjs";
import { s9KontaktNachweisLesen } from "./s9-ablage.mjs";

const aktiv = () => vertragsdatenAn() && !qaModusAktiv() && process.env.CENTRIC_VERTRAGSBENACHRICHTIGUNG === "true";

async function raumIstGeloeschtBestaetigt(store, raum) {
  try {
    const buchAnker = await store.get(LOESCHBUCH_ANKER, { type: "json" });
    if (!buchAnker || typeof buchAnker !== "object" || Array.isArray(buchAnker) || typeof buchAnker.id !== "string") {
      return false;
    }
    const nachtrag = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" });
    if (nachtrag !== null && nachtrag !== undefined) return false;
    const buch = await loeschbuchGeprueft(store, { lesend: true });
    const lage = loeschbuchLage();
    if (Array.isArray(lage.ursachen) && (lage.ursachen.includes("buch") || lage.ursachen.includes("nachtrag"))) {
      return false;
    }
    if (!buch || !Array.isArray(buch.ids) || !buch.ids.includes(buchAnker.id) || !Array.isArray(buch.eintraege)) {
      return false;
    }
    if (!eintraegeDesRaums(buch, raum).some((e) => e && e.art === "raum")) return false;
    return (await raumBedienbar(store, raum)) === false;
  } catch {
    return false;
  }
}

async function kontakteLesen(store, vertrag) {
  const stand = await slaLesen(store, vertrag);
  if (!stand || !aktiv()) return null;
  if (vertrag.historie && vertrag.historie.at(-1)?.hash !== stand.v.historie.at(-1)?.hash) return null;
  const paar = await kontaktPaar(store, stand.v, stand.buch.kontakte);
  if (paar) return { hauptkontakt: paar[0], vertretung: paar[1] };
  if (!await raumIstGeloeschtBestaetigt(store, stand.v.raum)) return null;
  const s9Paar = await s9KontaktNachweisLesen(store, stand.v);
  if (!s9Paar || !s9Paar.hauptkontakt || !s9Paar.vertretung) return null;
  const hMail = typeof s9Paar.hauptkontakt.email === "string" ? s9Paar.hauptkontakt.email.trim().toLowerCase() : "";
  const vMail = typeof s9Paar.vertretung.email === "string" ? s9Paar.vertretung.email.trim().toLowerCase() : "";
  if (!hMail || !vMail || hMail === vMail) return null;
  if (s9Paar.hauptkontakt.inAppErreichbar !== false || s9Paar.vertretung.inAppErreichbar !== false) return null;
  return {
    hauptkontakt: { personId: s9Paar.hauptkontakt.personId, email: hMail, inAppErreichbar: false },
    vertretung: { personId: s9Paar.vertretung.personId, email: vMail, inAppErreichbar: false },
  };
}

async function postfach(store, eintrag, text) {
  const { raum, mandantId, empfaengerRef, empfaengerRolle, schluessel } = eintrag;
  if (!aktiv() || !["hauptkontakt", "vertretung"].includes(empfaengerRolle) ||
    !raum || !mandantId || !empfaengerRef || !schluessel || typeof text !== "string" ||
    !text.trim() || text.length > TEXT_MAX) return { ok: false };
  return unterRaumsperre(raum, async () => {
    const kontakte = await kontakteLesen(store, eintrag);
    if (!kontakte || kontakte[empfaengerRolle].personId !== empfaengerRef) return { ok: false };
    const mit = await bestandLesenStreng(store, raum);
    const m = eigenerMandant(mit.bestand, { mandantId });
    if (!m) return { ok: false };
    const id = "n-vertrag-" + createHash("sha256").update(schluessel).digest("hex");
    const alt = Array.isArray(m.nachrichten) ? m.nachrichten : [];
    const vorhanden = alt.find((n) => n.id === id);
    if (vorhanden) return { ok: vorhanden.personId === empfaengerRef && vorhanden.quelle?.art === "vertragsereignis" &&
      vorhanden.text === text };
    const nachricht = servermitteilung({ id, personId: empfaengerRef, art: "vertragsereignis",
      titel: "Hinweis zum Vertrag", text, ziel: null, quelle: { art: "vertragsereignis" } });
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) =>
      x === m ? { ...m, nachrichten: [nachricht, ...alt] } : x) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return { ok: false };
    const r = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "system:vertragsereignis" });
    return { ok: r.ok === true };
  });
}

// Niemals Vertragsdaten, Empfänger oder Meldungstexte in interne Kanäle übernehmen.
async function alarmieren(store, meldung) {
  if (!aktiv()) return { ok: false };
  const tag = betriebstag();
  const merkmal = createHash("sha256").update(JSON.stringify([meldung?.raum, meldung?.mandantId,
    meldung?.schluessel, meldung?.grund])).digest("hex");
  const key = "vertragsalarm:" + merkmal;
  const letzte = await store.get(key, { type: "json" });
  if (letzte?.tag === tag) return { ok: letzte.angenommen === true };
  await store.setJSON(key, { tag, angenommen: false });
  const kundenAdressen = await kundenAdressenAusStore(store);
  let mailOk = false, pushOk = false;
  const sender = kanaeleSender({
    store, kundenAdressen, nurAndroidPush: true,
    mail: async (an, betreff, text, opt) => {
      if (!internerAlarmEmpfaengerPruefen({ kanal: "email", empfaenger: an, kundenAdressen, allowlistPflicht: true }).ok)
        return { ok: false, klasse: "dauerhaft", fehler: "Kein freigegebenes Betreiberziel." };
      const r = await sendeMail(an, betreff, text, opt);
      mailOk = r.ok === true && !r.trocken;
      return r;
    },
    push: async (...argumente) => {
      const r = await sendePush(...argumente);
      pushOk ||= r.ok === true && !r.trocken;
      return r;
    },
  });
  await sender({ art: "Vertragsbenachrichtigung", stufe: "kritisch",
    betroffen: ["Zustellung prüfen"], zeit: new Date().toISOString() });
  await store.setJSON(key, { tag, angenommen: mailOk && pushOk });
  return { ok: mailOk && pushOk };
}

// Ausschließlich für den serverinternen, verankerten S9-Leser. Keine HTTP-Daten.
export async function loeschstandFuerEreignis(v, lesen) {
  const vorgangId = kuendigungsVorgangId(v);
  const anker = v.historie.at(-1)?.hash;
  if (!vorgangId || !anker || typeof lesen !== "function") return null;
  const {raum, mandantId} = v;
  const s = await lesen({raum, mandantId, vorgangId, anker});
  if (!s || s.anker !== anker || s.raum !== raum || s.mandantId !== mandantId ||
      s.vorgangId !== vorgangId || s.verifiziert !== true || s.gesperrt !== false ||
      s.aufbewahrungGeprueft !== true || s.freigegeben !== true ||
      s.antrag?.mandantId !== mandantId || !loeschfreigabePruefen(v.pilotRichtlinie,s.antrag).ok) return null;
  const n = s.nachweis;
  if (n && (n.vollzogen !== true || n.verifiziert !== true || n.vorgangId !== vorgangId ||
      n.raum !== raum || n.mandantId !== mandantId || !n.belegId || n.am > betriebstag())) return null;
  return {raum, mandantId, vorgangId, freigegeben:true, aufbewahrungGeprueft:true, gesperrt:false,
    zulaessigAm:s.zulaessigAm, nachweis:n ? {am:n.am,umfang:n.umfang,vollzogen:true,belegId:n.belegId} : null};
}

// Auch beim zweiten Lesen direkt vor der Zustellung gilt der aktuelle
// Mandantenstand. Ein tatsächlicher Vollzug bleibt nach der Raumlöschung belegbar.
async function mitSperrstand(store, v, lesen) {
  const stand = await loeschstandFuerEreignis(v, lesen);
  if (!stand || stand.nachweis) return stand;
  try {
    if (!kalendertagEcht(stand.zulaessigAm) || !await raumBedienbar(store, v.raum)) return null;
    const { bestand } = await bestandLesenStreng(store, v.raum);
    const m = eigenerMandant(bestand, { mandantId: v.mandantId });
    if (!m || String(m.id) !== v.mandantId) return null;
    // Dieselbe Priorität wie in aufbewahrung-verwaltung.mjs:214,784,840.
    // Ein vorhandener ungültiger Wert darf keine leere Sperrliste vortäuschen.
    if (!Object.hasOwn(m, "loeschsperren") && m.aufbewahrung !== undefined && m.aufbewahrung !== null
      && (typeof m.aufbewahrung !== "object" || Array.isArray(m.aufbewahrung))) return null;
    const liste = Object.hasOwn(m, "loeschsperren") ? m.loeschsperren
      : m.aufbewahrung && Object.hasOwn(m.aufbewahrung, "loeschsperren")
        ? m.aufbewahrung.loeschsperren : [];
    if (!Array.isArray(liste)) return null;
    const heute = betriebstag();
    for (const e of liste) {
      if (!e || String(e.mandantId) !== v.mandantId || !SPERR_STATUS.includes(e.status)
        || !SPERR_UMFAENGE.includes(e.umfang) || !kalendertagEcht(e.gueltigAb)
        || (e.gueltigBis != null && (!kalendertagEcht(e.gueltigBis) || e.gueltigBis < e.gueltigAb))) return null;
      if (e.status === "abgelaufen" && (!e.gueltigBis || e.gueltigBis >= heute)) return null;
      if (e.status === "aufgehoben" && (!kalendertagEcht(e.aufgehobenAm) || e.aufgehobenAm > heute)) return null;
    }
    // Der Raum umfasst alle Klassen und Personen. Auch eine bereits
    // terminierte Sperre am angekündigten Löschdatum schließt die Warnung aus.
    for (const tag of [heute, stand.zulaessigAm]) {
      if (sperrenAktivFuerKlasse(liste, "", tag, { mandantId: v.mandantId }).length) return null;
    }
    return stand;
  } catch { return null; }
}

export async function vertragsereignisTakt(store, lesen = null) {
  if (!aktiv()) return;
  return vertragsereignisLauf(store, {
    heute: betriebstag(),
    kontakte: (vertrag) => kontakteLesen(store, vertrag),
    inApp: (eintrag, text) => postfach(store, eintrag, text),
    alarm: (meldung) => alarmieren(store, meldung),
    loeschstand: v => mitSperrstand(store, v, lesen),
  });
}
