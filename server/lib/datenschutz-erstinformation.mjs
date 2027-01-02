/* AVV § 9. Nur Vorbereitung und persönlicher Vermerk, kein Versand.
   Der globale Alarm enthält keine Kundenkennung. Der Vermerk gehört zum
   Vertrag und nennt weder Anschrift noch Einzelheiten der Verletzung. */
import { createHash } from "node:crypto";
import { historieLesen, VORFALL_FOLGE } from "./alarm-historie.mjs";
import { vertragLesen, vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { sitzungPersonGilt } from "./arbeitssitzung.mjs";
import { raumBedienbar } from "./loeschbuch.mjs";
import { istTestOderDemoraum } from "./testraum.mjs";
import { pilotBetriebsKontaktePruefen } from "./betriebs-richtlinien.mjs";
import { personAdresse, adresseBestaetigt } from "./mailbestaetigung.mjs";
import { betriebstag } from "./betriebszeit.mjs";

const abdruck = (werte) => createHash("sha256").update(JSON.stringify(werte)).digest("hex");
const ablehnen = (fehler, status = 422) => ({ status, daten: { fehler } });
const veraendert = () => ablehnen("Der Stand hat sich geändert. Bitte Vorfall und Vertrag erneut laden.", 409);
const keinKontakt = () => ablehnen("Kein eindeutig benannter und bestätigter Kontakt. Bitte den vereinbarten sicheren Meldeweg unverzüglich außerhalb der Anwendung nutzen.");
const istZeit = (t) => typeof t === "string" && Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t;

async function empfaenger(store, vertrag, personId) {
  const { raum, mandantId } = vertrag;
  if (!await raumBedienbar(store, raum)) return null;
  const { bestand } = await bestandLesenStreng(store, raum);
  const betriebe = bestand?.mandanten?.filter((x) => x?.id === mandantId);
  if (betriebe?.length !== 1 || istTestOderDemoraum(raum, betriebe[0])) return null;
  const m = betriebe[0];
  const personen = m.personen.filter((p) => String(p.id) === personId);
  if (personen.length !== 1 || !sitzungPersonGilt(bestand, { mandantId, person: personen[0].id })) return null;
  const p = personen[0];
  if (p.anonym || p.gesperrt || p.aktiv === false || (p.eintritt && p.eintritt > betriebstag())) return null;
  // Die Vertragsrolle allein berechtigt nicht zur Vorfallinformation.
  // Zusätzlich muss der Betreiber die Datenschutzweisung im Einzelfall bestätigen.
  const profil = vertrag.pilotRichtlinie;
  if (profil) {
    const pruefung = pilotBetriebsKontaktePruefen(profil);
    const kontakt = pruefung.profil?.vertragsempfaenger;
    if (!pruefung.ok || pruefung.profil?.mandantId !== mandantId || kontakt?.id !== personId
      || kontakt.kanal !== "email" || !kontakt.ausdruecklichBenannt
      || !kontakt.benanntAm || kontakt.benanntAm.slice(0, 10) > betriebstag()) return null;
  } else if (p.rolle !== "leitung") return null;
  const adresse = personAdresse(p);
  if (!adresse || !(await adresseBestaetigt(store, raum, mandantId, p.id, adresse))) return null;
  return { adresse, rolle: profil ? "Benannter Vertragsempfänger" : "Leitung mit gesonderter Weisung" };
}

export async function datenschutzErstinformation(store, a, akteur) {
  const { id, kenntnis, status, raum, mandantId, personId, schritt } = a;
  if (!["pruefen", "zuordnen", "vermerken"].includes(schritt)
    || typeof id !== "string" || !/^[a-f0-9]{16}$/.test(id) || !istZeit(kenntnis)
    || typeof personId !== "string" || !personId.trim() || personId.length > 120 || a.betroffen !== true
    || a.benannt !== true || typeof status !== "string" || !Object.hasOwn(VORFALL_FOLGE, status))
    return ablehnen("Vorfall, betroffenen Vertrag und benannte Person prüfen.");
  let vertragskey;
  try { vertragskey = vertragSchluessel(raum, mandantId); }
  catch { return ablehnen("Datenraum und Betrieb anhand des Vertrags prüfen."); }
  return unterRaumsperre("betreiber:vertrag", async () => {
    const r = await vertragLesen(store, raum, mandantId, { mitAnker: true });
    if (!r.ok) return ablehnen("Vertrag nicht verlässlich lesbar.", 503);
    const v = r.vertrag;
    if (!v || !v.historie?.[0]?.hash) return ablehnen("Kein passender Vertrag.");
    const identitaet = abdruck([vertragskey, v.historie[0].hash, id, kenntnis]);
    const key = "vorfallinformation:" + identitaet;
    const buch = await store.get(key, { type: "json" }) ?? { identitaet, eintraege: [] };
    const alt = buch.eintraege;
    if (buch.identitaet !== identitaet || !Array.isArray(alt) || alt.length > 2
      || alt.some((e, i) => !e || e.art !== (i === 0 ? "zugeordnet" : "manuell-informiert")
        || !istZeit(e.am) || (i === 1 && !istZeit(e.informiertAm))))
      return ablehnen("Der bisherige Nachweis ist nicht eindeutig lesbar.", 503);
    const kontakt = status === "abgeschlossen" || alt.length === 2 ? null : await empfaenger(store, v, personId);
    const h = await historieLesen(store);
    const treffer = h.vorfaelle.filter((e) => e?.id === id);
    if (treffer.length !== 1 || treffer[0].kenntnis !== kenntnis || treffer[0].status !== status) return veraendert();
    const jetzt = Date.now();
    const am = new Date(jetzt).toISOString();
    const zielMs = Date.parse(kenntnis) + 24 * 3600000;
    if (!Number.isFinite(new Date(zielMs).getTime())) return veraendert();
    const ziel = new Date(zielMs).toISOString();
    const sichtbar = () => alt.map((e) => ({ art: e.art, am: e.am, informiertAm: e.informiertAm || null }));
    const ausgabe = (stand, rolle) => ({ status: 200, daten: { ok: true, versand: false,
      stand, rolle, ziel, verlauf: sichtbar() } });
    // Historie bleibt auch nach einer Rollenänderung lesbar. Keine
    // Übertragung einer alten Zuordnung auf eine andere Person oder Adresse.
    if (alt.length === 2 || status === "abgeschlossen") {
      if (schritt !== "pruefen") return veraendert();
      return ausgabe(null, "Nur Verlauf");
    }
    if (!kontakt) return keinKontakt();
    const person = abdruck([identitaet, personId, kontakt.adresse]);
    if (alt.length && alt[0].person !== person) return keinKontakt();
    const standJetzt = () => abdruck([identitaet, status, person, v.historie.at(-1).hash, akteur, alt]);
    const stand = standJetzt();
    if (schritt === "pruefen") return ausgabe(stand, kontakt.rolle);
    if (a.stand !== stand || !akteur) return veraendert();
    const eintrag = { am, akteur, person, betroffen: true, weisungGeprueft: true, vertragsstand: v.historie.at(-1).hash };
    if (schritt === "zuordnen") {
      if (alt.length) return veraendert();
      alt.push({ ...eintrag, art: "zugeordnet" });
    } else {
      if (alt.length !== 1 || a.persoenlich !== true || !istZeit(a.informiertAm)
        || Date.parse(a.informiertAm) < Date.parse(kenntnis) || Date.parse(a.informiertAm) > jetzt)
        return ablehnen("Tatsächliche Erstinformation zwischen Kenntnis und jetzt persönlich bestätigen.");
      alt.push({ ...eintrag, art: "manuell-informiert", informiertAm: a.informiertAm });
    }
    await store.setJSON(key, buch);
    return ausgabe(alt.length === 1 ? standJetzt() : null, kontakt.rolle);
  });
}
