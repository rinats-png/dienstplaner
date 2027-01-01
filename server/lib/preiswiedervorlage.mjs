/* OP-09. Eine persönliche Entscheidung ist kein Buchungsauftrag. Der einzig
   schreibende Preisweg bleibt die bestehende Preisverwaltung. */
import { createHash, randomUUID } from "node:crypto";
import { bestandLesenStreng } from "./bestand.mjs";
import { sitzungPersonGilt } from "./arbeitssitzung.mjs";
import { vertragLesen, vertragSchluessel } from "./vertragsstatus-ablage.mjs";
import { freigegebeneUnterlagen, offeneKuendigung } from "./vertragsannahme.mjs";
import { annahmeLesenVerankert } from "./vertragsannahme-anker.mjs";
import { pilotBetriebsKontaktePruefen } from "./betriebs-richtlinien.mjs";
import { preisTermine } from "./vertragsankuendigung.mjs";
import { preisversionFuer } from "./preise.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { istTestOderDemoraum } from "./testraum.mjs";
import { qaModusAktiv } from "./qa-raum.mjs";
import { vertragsdatenAn } from "./schalter.mjs";
import { buchungAktiv } from "./zahlungsadapter.mjs";
import { personAdresse, adresseBestaetigt } from "./mailbestaetigung.mjs";

export const PRAEFIX = "preiswiedervorlage:";
export const preiswege = ["Frist verlängern", "Individuelles Angebot", "Befristet alter Preis",
  "Einvernehmlicher Tarifwechsel", "Zulässige Änderung optionaler Leistungen", "Ordentliche Kündigung prüfen", "Unverändert fortführen"];
export const preisAktiv = () => !qaModusAktiv() && vertragsdatenAn() && buchungAktiv() && !!freigegebeneUnterlagen();
export const fingerabdruck = wert => createHash("sha256").update(JSON.stringify(wert)).digest("hex");
export class PreisFehler extends Error {}
export function voraus(ok, text) {
  if (!ok) throw new PreisFehler(text);
}
const hatSteuerOderKlammer = (s) => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0x3c || c === 0x3e) return true;
  }
  return false;
};
const eingabe = (wert, max = 500) => {
  voraus(typeof wert === "string" && wert.trim() && wert.length <= max && !hatSteuerOderKlammer(wert),
    "Bitte alle benötigten Angaben ohne Steuerzeichen ausfüllen.");
  return wert.trim();
};
const betrag = wert => {
  voraus(Number.isSafeInteger(wert) && wert >= 0 && wert <= 999999999, "Bitte Nettobetrag in Cent prüfen.");
  return wert;
};

export async function preisKontext(store, raum, mandantId) {
  const key = PRAEFIX + vertragSchluessel(raum, mandantId);
  const heute = betriebstag();
  const v = await vertragLesen(store, raum, mandantId, { mitAnker: true });
  const a = await annahmeLesenVerankert(store, raum, mandantId, { mitAnker: true });
  const frei = freigegebeneUnterlagen();
  if (!frei || !v.ok || !a.ok) throw new PreisFehler("Kein offener, aktiver Vertrag.");
  const vertrag = v.vertrag;
  voraus(vertrag?.status === "aktiv" && vertrag.vertragsbeginn && vertrag.vertragsbeginn <= heute
    && !vertrag.vertragsendeAm && !offeneKuendigung(a.kette, vertrag, heute), "Kein offener, aktiver Vertrag.");
  const { bestand } = await bestandLesenStreng(store, raum);
  const liste = bestand?.mandanten?.filter(m => String(m.id) === mandantId);
  voraus(liste?.length === 1, "Betrieb nicht eindeutig.");
  const m = liste[0];
  voraus(!istTestOderDemoraum(raum, m), "Keine Vertragszustellung im Test- oder Demoraum.");
  const profil = vertrag.pilotRichtlinie ?? m.pilotRichtlinie;
  voraus(!profil || (profil.mandantId === mandantId && pilotBetriebsKontaktePruefen(profil).ok), "Vertragskontakt prüfen.");
  const kontakt = profil?.vertragsempfaenger;
  const jahresAb = m.preisgestaltung?.jahresvorauszahlung?.ab ?? null;
  const termine = preisTermine(heute, jahresAb);
  voraus(termine, "Jahresbindung prüfen.");
  const version = preisversionFuer(m);
  const bindung = fingerabdruck([raum, mandantId, vertrag.vertragsId, vertrag.vertragsbeginn, vertrag.historie[0].hash]);
  const stand = fingerabdruck([bindung, frei, version, m.preisgestaltung, kontakt, m.tarif]);
  const daten = await store.get(key, { type: "json" }) ?? { bindung, revision: 0, angebote: [] };
  voraus(daten.bindung === bindung && Number.isSafeInteger(daten.revision) && Array.isArray(daten.angebote),
    "Preisverlauf nicht eindeutig zuordenbar.");
  return { key, raum, mandantId, vertragsId: vertrag.vertragsId, heute, bestand, m, kontakt, jahresAb, termine, version, frei, stand, daten,
    aktuell: daten.angebote.at(-1), angenommen: a.kette.some(e => e.art === "annahme" && e.fassung === frei.fassung
      && frei.dokumente.every(d => e.dokumente.some(x => d.id === x.id && d.sha256 === x.sha256))) };
}

export async function kontaktAdresse(store, ctx, id) {
  const { bestand, m, kontakt, raum, mandantId } = ctx;
  const personen = m.personen.filter(p => String(p.id) === id && p.rolle === "leitung" && !p.anonym && !p.gesperrt && p.aktiv !== false);
  voraus(personen.length === 1 && sitzungPersonGilt(bestand, { mandantId, person: personen[0].id })
    && (!kontakt || (kontakt.kanal === "email" && kontakt.id === id)), "Aktive benannte Vertragsleitung mit E-Mail erforderlich.");
  const an = personAdresse(personen[0]);
  voraus(an && await adresseBestaetigt(store, raum, mandantId, personen[0].id, an), "Bestätigte Vertragsadresse fehlt.");
  return an;
}

export function preisAnsicht(ctx, intern, person) {
  const { daten, heute, aktuell, stand, termine, version, angenommen, frei } = ctx;
  const offen = aktuell?.status === "offen";
  const antwortMoeglich = offen && aktuell.stand === stand && aktuell.wirksamAm > heute && angenommen;
  if (intern) return { ...daten, heute, stand, termine, version, angenommen, wege: preiswege,
    empfaenger: ctx.kontakt?.id, fassung: frei.fassung, antwortMoeglich,
    faellig: (offen || aktuell?.status === "abgelehnt") && aktuell.termine.betreiber.some(t => t.datum <= heute) };
  if (!aktuell || aktuell.empfaenger !== person || (ctx.kontakt && ctx.kontakt.id !== person)) return null;
  const { id, alt, neu, konditionen, wirksamAm, status, fassung, sonderkuendigungBis, erstellt, preisversion } = aktuell;
  return { revision: daten.revision, heute, antwortMoeglich, angenommen,
    angebot: { id, alt, neu, konditionen, wirksamAm, status, fassung, sonderkuendigungBis, erstellt, preisversion,
      antwort: aktuell.verlauf.find(e => ["zugestimmt", "abgelehnt"].includes(e.art))?.art } };
}

export async function preisAendern(store, ctx, b, intern, person) {
  const { daten, aktuell, heute, stand, jahresAb, frei } = ctx;
  voraus(b.revision === daten.revision && (aktuell?.id ?? null) === b.id, "Stand geändert. Bitte neu laden.");
  const am = new Date().toISOString();
  const ereignis = { am, durch: person, art: b.art };
  if (intern && b.art === "angebot") {
    voraus(stand === b.stand && b.bestaetigt === true && ctx.angenommen, "Vertragsstand und Berechtigung bestätigen.");
    voraus(!aktuell || aktuell.status === "abgeschlossen", "Zuerst den bisherigen Vorgang abschließen.");
    const empfaenger = eingabe(b.empfaenger, 120);
    const adresse = await kontaktAdresse(store, ctx, empfaenger);
    const termine = preisTermine(heute, jahresAb, b.wirksamAm);
    voraus(termine && typeof b.wirksamAm === "string", "Vorlauf oder bezahltes Vorausjahr beachten.");
    daten.angebote.push({ id: randomUUID(), stand, empfaenger, adressBindung: fingerabdruck(adresse),
      erstellt: heute, wirksamAm: b.wirksamAm, fassung: frei.fassung, dokumente: frei.dokumente,
      preisversion: ctx.version, alt: betrag(b.alt), neu: betrag(b.neu), konditionen: eingabe(b.konditionen, 1200),
      sonderkuendigungBis: termine.sonderkuendigungBis, termine, status: "offen", versand: {},
      verlauf: [{ ...ereignis, grundlage: eingabe(b.grundlage), bestaetigt: true }] });
  } else if (intern) {
    voraus(aktuell && aktuell.status !== "abgeschlossen", "Kein offener Vorgang.");
    voraus(b.bestaetigt === true, "Persönliche Bestätigung erforderlich.");
    const ergebnis = eingabe(b.ergebnis);
    const folge = eingabe(b.folge);
    if (b.art === "telefon") {
      const kontaktAm = new Date(b.kontaktAm);
      voraus(typeof b.kontaktAm === "string" && Number.isFinite(kontaktAm.getTime())
        && kontaktAm.toISOString() >= aktuell.verlauf[0].am && kontaktAm.toISOString() <= am, "Zeitpunkt des Anrufs prüfen.");
      aktuell.verlauf.push({ ...ereignis, kontaktAm: kontaktAm.toISOString(), ergebnis, folge });
    } else {
      voraus(b.art === "abschluss" && preiswege.includes(b.weg) && b.bestaetigt === true, "Persönliche Entscheidung erforderlich.");
      voraus(aktuell.status === "zugestimmt" || aktuell.verlauf.some(e => e.art === "telefon"),
        "Zuerst den persönlichen telefonischen Kontaktversuch dokumentieren.");
      voraus(!["Einvernehmlicher Tarifwechsel", "Zulässige Änderung optionaler Leistungen"].includes(b.weg)
        || (aktuell.status === "zugestimmt" && aktuell.stand === stand), "Eine passende Zustimmung fehlt.");
      aktuell.verlauf.push({ ...ereignis, weg: b.weg, ergebnis, folge, bisher: aktuell.status });
      aktuell.status = "abgeschlossen";
    }
  } else {
    voraus(["zugestimmt", "abgelehnt"].includes(b.art) && b.bestaetigt === true
      && preisAnsicht(ctx, false, person)?.antwortMoeglich, "Angebot, Vertretungsberechtigung und Unterlagen prüfen.");
    const adresse = await kontaktAdresse(store, ctx, person);
    voraus(fingerabdruck(adresse) === aktuell.adressBindung, "Vertragskontakt hat sich geändert.");
    aktuell.verlauf.push({ ...ereignis, vertretungsberechtigt: true, angebot: aktuell.id, stand });
    aktuell.status = b.art;
  }
  daten.revision++;
  await store.setJSON(ctx.key, daten);
  return preisAnsicht({ ...ctx, aktuell: daten.angebote.at(-1) }, intern, person);
}
