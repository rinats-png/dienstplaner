import { einmalZustellen, zustellreferenzBereit } from "./op09-zustellreferenz.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { vertragsdatenAn } from "./schalter.mjs";
import { vertragLesen, vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { raumBedienbar } from "./loeschbuch.mjs";
import { bestandLesen } from "./bestand.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { istTestOderDemoraum } from "./testraum.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { bestaetigtAm, personAdresse } from "./mailbestaetigung.mjs";
import { alarmMailAdresse } from "./alarm-kanaele.mjs";
import { sendeMail } from "./post.mjs";
import { angezeigt, sicht } from "./sla-wartung.mjs";
import { bearbeiten, erinnern, Eingabefehler } from "./sla-vorgaenge.mjs";

const prefix = "sla:vertrag:";
const sperre = (ziel, fn) => unterRaumsperre("sla:" + vertragSchluessel(ziel.raum, ziel.mandantId), fn);
export const versandAn = () => !qaModusAktiv() && vertragsdatenAn() && process.env.CENTRIC_SLA_WARTUNGSMAIL === "true";

export async function slaLesen(store, { raum, mandantId }) {
  const r = await vertragLesen(store, raum, mandantId, { mitAnker: true });
  if (!r.ok) throw new Error("Vertragsstand nicht lesbar");
  const v = r.vertrag;
  if (!v) return null;
  const key = "sla:" + vertragSchluessel(raum, mandantId);
  const anker = v.historie[0].hash;
  const buch = await store.get(key, { type: "json" }) ?? { anker, version: 0, liste: [] };
  if (buch.anker !== anker || !Array.isArray(buch.liste)) throw new Error("Vertragszuordnung prüfen");
  return { v, key, buch };
}

export async function kontaktPaar(store, v, ids) {
  const { raum, mandantId } = v;
  if (!await raumBedienbar(store, raum)) return null;
  const { bestand } = await bestandLesen(store, raum);
  const m = eigenerMandant(bestand, { mandantId });
  if (!m || istTestOderDemoraum(raum, m)) return null;
  const profil = v.pilotRichtlinie;
  if (profil) {
    if (profil.mandantId !== mandantId) return null;
    ids = [profil.hauptkontakt, profil.vertretung].map((p) => p?.kanal === "email" ? p.id : null);
  }
  if (!Array.isArray(ids) || ids.length !== 2 || ids[0] === ids[1]) return null;
  const heute = betriebstag();
  const paar = [];
  for (const id of ids) {
    if (typeof id !== "string" || !id || id.length > 100) return null;
    const treffer = m.personen.filter((p) => String(p.id) === id);
    const p = treffer[0];
    if (treffer.length !== 1 || p.anonym || p.aktiv === false || p.gesperrt ||
      (p.eintritt && p.eintritt > heute) || (p.austritt && p.austritt < heute)) return null;
    const mail = alarmMailAdresse(personAdresse(p));
    if (!mail || !await bestaetigtAm(store, raum, mandantId, p)) return null;
    paar.push({ personId: id, email: mail, inAppErreichbar: true });
  }
  return paar[0].email.toLowerCase() !== paar[1].email.toLowerCase() ? paar : null;
}

const aktiv = (v) => ["testbetrieb", "aktiv", "gekuendigt"].includes(v.status) &&
  (!v.vertragsendeAm || betriebstag() <= v.vertragsendeAm);
export function slaAendern(store, ziel, a) {
  return sperre(ziel, async () => {
    const stand = await slaLesen(store, ziel);
    if (!stand || !aktiv(stand.v) || stand.buch.anker !== a.anker ||
        stand.buch.version !== a.version || !await raumBedienbar(store, ziel.raum))
      throw new Eingabefehler("Kein aktiver Vertrag oder geänderter Stand. Bitte neu laden.");
    const { buch, key, v } = stand;
    if (a.aktion === "kontakte") {
      if (v.pilotRichtlinie || a.geprueft !== true || !await kontaktPaar(store, v, a.kontakte))
        throw new Eingabefehler("Zwei berechtigte Kontakte mit bestätigten, verschiedenen Adressen sind erforderlich.");
      buch.kontakte = a.kontakte;
      buch.benanntAm = Date.now();
      buch.version++;
    } else await bearbeiten(store, buch, a, Date.now());
    await store.setJSON(key, buch);
  });
}

const format = (t) => new Date(t).toLocaleString("de-DE", { timeZone: "Europe/Berlin",
  dateStyle: "medium", timeStyle: "short" });
function nachricht(e, p) {
  const art = e.art === "stoerung" ? "Störung" : e.art === "sicherheit" ? "Dringende Wartung" : "Wartung";
  const ende = e.bis ? " bis " + format(e.bis) + " (" + Math.ceil((e.bis - e.von) / 60000) + " Minuten)" : ", Ende noch offen";
  return ["CENTRIC · " + art + " · " + p.grund,
    art + " · " + p.grund + "\n" + format(e.von) + ende + " (Ortszeit Berlin)\n" +
    sicht(e).funktionen.join(", ") + (e.abschluss ? "\nBehebung geprüft. Abschluss am " + format(e.abschluss) : "")];
}

async function zustellen(store, stand, bis) {
  const { v, key, buch } = stand;
  if (!aktiv(v)) return;
  for (const e of buch.liste) {
    const jetzt = Date.now();
    if (jetzt >= bis) return;
    if (erinnern(e, jetzt)) await store.setJSON(key, buch);
    const p = e.post.find((x) => !x.ersetzt && !x.erledigt);
    if (!p || p.laeuft || p.unklar || jetzt < (p.naechster ?? 0)) continue;
    if (p.grund === "Erinnerung" && (jetzt >= e.von || e.beginn || !angezeigt(e))) {
      p.ersetzt = true;
      await store.setJSON(key, buch);
      continue;
    }
    const paar = await kontaktPaar(store, v, buch.kontakte);
    p.versuche++;
    p.naechster = jetzt + Math.min(30, p.versuche) * 60000;
    p.kontaktfehler = !paar;
    if (paar) {
      // Vor dem externen Seiteneffekt reservieren. Ein Absturz verlangt
      // Klärung statt eines doppelten Versands auf Verdacht.
      await zustellreferenzBereit();
      p.laeuft = true;
      await store.setJSON(key, buch);
      const [betreff, text] = nachricht(e, p);
      await Promise.all(paar.map(async ({ email: an }, i) => {
        if (p.gesendet[i]) return;
        // Dieselbe Erinnerung kann nach einem Rücksprung zu anderer Uhrzeit entstehen.
        const r = await einmalZustellen(["sla", key, buch.anker, e.id, e.post.indexOf(p), p.grund, i],
          () => sendeMail(an, betreff, text));
        p.gesendet[i] = r.ok === true && !r.trocken;
        if (!p.gesendet[i]) p.unklar = true;
      }));
      p.laeuft = false;
      if (p.gesendet.every(Boolean)) {
        p.erledigt = Date.now();
        if (["Hinweis", "Änderung"].includes(p.grund)) e.angekuendigt = p.erledigt;
      }
    }
    await store.setJSON(key, buch);
  }
}

export function slaZustellen(store, ziel, bis) {
  if (!versandAn()) return;
  return sperre(ziel, async () => {
    const stand = await slaLesen(store, ziel);
    if (stand) await zustellen(store, stand, bis);
  });
}

let weiter = 0;
export async function slaTakt(store, abbruch) {
  if (!versandAn()) return;
  const bis = Date.now() + 50000;
  const { blobs } = await store.list({ prefix });
  for (let i = 0; i < blobs.length && Date.now() < bis && !abbruch(); i++) {
    const key = blobs[weiter++ % blobs.length].key;
    const [raum, mandantId] = key.slice(prefix.length).split(":");
    try { await slaZustellen(store, { raum, mandantId }, bis); }
    catch { console.error("Wartungsmitteilung zurückgestellt. Vertragsstand oder Zustellung prüfen."); }
  }
}
