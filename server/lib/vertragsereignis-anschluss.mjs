import { createHash } from "node:crypto";
import { vertragsereignisLauf } from "./vertragsereignis-lauf.mjs";
import { vertragsdatenAn } from "./schalter.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { kontaktPaar, slaLesen } from "./sla-ablage.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { servermitteilung, TEXT_MAX } from "./mitteilungen.mjs";
import { kanaeleSender, kundenAdressenAusStore } from "./alarm-kanaele.mjs";
import { internerAlarmEmpfaengerPruefen } from "./betriebs-richtlinien.mjs";
import { sendeMail } from "./post.mjs";
import { sendePush } from "./webpush.mjs";

const aktiv = () => vertragsdatenAn() && !qaModusAktiv() && process.env.CENTRIC_VERTRAGSBENACHRICHTIGUNG === "true";

async function kontakteLesen(store, vertrag) {
  const stand = await slaLesen(store, vertrag);
  if (!stand || !aktiv()) return null;
  if (vertrag.historie && vertrag.historie.at(-1)?.hash !== stand.v.historie.at(-1)?.hash) return null;
  const paar = await kontaktPaar(store, stand.v, stand.buch.kontakte);
  if (!paar) return null;
  return { hauptkontakt: paar[0], vertretung: paar[1] };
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

export async function vertragsereignisTakt(store) {
  if (!aktiv()) return;
  return vertragsereignisLauf(store, {
    heute: betriebstag(),
    kontakte: (vertrag) => kontakteLesen(store, vertrag),
    inApp: (eintrag, text) => postfach(store, eintrag, text),
    alarm: (meldung) => alarmieren(store, meldung),
    // Kein Löschvollzug aus Fristen oder einem Vertragsstatus ableiten.
  });
}
