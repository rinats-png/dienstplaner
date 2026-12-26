/* ==========================================================================
   DAS PREISMODELL — eine Fassung, drei Leser

   Hier stehen die Zahlen, aus denen sich ein Monatspreis ergibt. Sie
   standen vorher zweimal: einmal in App.jsx für Abrechnung und
   Betreiberkonsole, einmal in main.jsx für den öffentlichen Rechner vor
   der Anmeldung. Zwei Fassungen derselben Preisliste sind eine zu viel —
   die zweite driftet, und was driftet, ist am Ende ein Preisversprechen,
   das die Anwendung nicht einhält. Genau das war passiert: In main.jsx
   fehlte `paketeFrei`, und ein Leistungstext lautete anders.

   Der Aufbau in drei Sätzen:

     Die Grundgebühr der Stufe deckt ein Kontingent an Planer-Zugängen
     und ein Kontingent an Standorten beliebiger Größe.

     Jeder Planer-Zugang darüber kostet eine feste Pauschale — unabhängig
     davon, wie groß der Betrieb ist.

     Jeder Standort über dem Kontingent kostet nach SEINER eigenen Größe,
     nicht nach der des Betriebs. Die Bänder dazu stehen in standorte.js,
     zusammen mit der Begründung, warum ein Standort unter fünfzehn
     Personen nichts kostet.

   Was nicht kostet: Beschäftigte ohne Planungsrecht, Betriebsrat und
   der erste aktive Betriebsleiter (in jeder Stufe kostenlos und nicht
   gegen die 15/16-Grenze gezählt). Jeder weitere Betriebsleiter und
   jeder Sub-Planer mit eigenen Planungsrechten zählt als Planer-Zugang.
   Wer geplant wird, zahlt nicht.

   Die Zahlen selbst stehen seit dem 03.12.2026 nur noch in der versionierten
   Preisquelle server/lib/preise.mjs (Betreiberentscheidung P-1 … P-7). Hier
   wird daraus die Anzeige gebaut: STUFEN = aktuelle Version (Angebot, Rechner);
   ein Vertrag rechnet mit seiner eigenen Version (stufenFuer, preisversionFuer).
   Die Website liest die Ableitung websitePreise() derselben Quelle.
   ========================================================================== */

import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_MERKMALE, PAKET_FREIGABEN, PAKET_ZUSTAENDE, kanonischesPaket, merkmalNutzbar, merkmaleInVorbereitung,
  paketNutzbar, paketZustand, paketBuchbar, paketAnzeige, pilotAktiv, merkmalName, paketZustandText, PREIS_NICHT_FESTGELEGT }
  from "../server/lib/paketstand.mjs";

import { PAKETE_ROH, PAKETE, paketVon, mitModulstand, inVorbereitungModule } from "../server/lib/paketliste.mjs";
import { preisversion, AKTUELLE_PREISVERSION, PREISVERSION_1211, PREISVERSION_1219, TODO_BETREIBERAUFTRAG_2026_12_19,
  PRO_NEUPREIS_AUS_AUFTRAG, websitePreise, FREIGABE_STAND, preisRechnen, paketPosten, inklusivPaketeAuswaehlen, inklusivPaketeVon,
  tarifVon, passenderTarif, tarifWechselVorschau, automatischeHochstufungZumFolgemonat, rueckgangUnterGrenze,
  jahresVorauszahlungBerechnen } from "../server/lib/preise.mjs";
import { paketZeilen, tarifLeistungen, leistungsZeile } from "../server/lib/leistungen.mjs";
/* Laufzeit des Testbetriebs für die Oberfläche — dieselbe Quelle, die der Server durchsetzt. */
export { TESTTAGE } from "../server/lib/testbetrieb.mjs";
export { PAKETE, paketVon, inVorbereitungModule };

/* Interne Vorgaben (WP-I4, E-21): aktive Vorgaben je Stufe — Basis 5, Business 25, Enterprise 50 (F8, 05.12.2026: gleich der Wirkgrenze; server/lib/vorgaben.mjs, VORGABEN_GRENZE_TEXT). */
export { VORGABEN_STUFENGRENZE, vorgabenGrenze } from "../server/lib/vorgaben.mjs";

export { paketNutzbar, merkmalNutzbar, merkmaleInVorbereitung, paketZustand, paketBuchbar,
  paketAnzeige, pilotAktiv, PAKET_ZUSTAENDE, merkmalName, paketZustandText };

/* Tarifwechsel-Motor und aktuelle Preisversion 2026-12-19 — einzige Quelle: server/lib/preise.mjs. */
export { PREISVERSION_1211, PREISVERSION_1219, TODO_BETREIBERAUFTRAG_2026_12_19, PRO_NEUPREIS_AUS_AUFTRAG, inklusivPaketeAuswaehlen, inklusivPaketeVon,
  passenderTarif, tarifWechselVorschau, automatischeHochstufungZumFolgemonat, rueckgangUnterGrenze, jahresVorauszahlungBerechnen };

/* Werbung folgt dem Zustand (G9, Review F2): „inklusive" nur, solange mindestens ein
   Branchenpaket Zustand 5 hat. Sonst steht dort, was stimmt: erst, sobald buchbar.
   Enterprise enthält seit der Preisversion 2026-12-03 EIN Paket nach Wahl (P-2, P-4); ältere
   Verträge behalten ihre zwei (Version des Vertrags). Die Zeilentexte stehen in server/lib/leistungen.mjs. */
/* Gespeicherte Tariftexte älterer Stände (db.tarife-Kopie) — werden in der Anzeige durch die passende Zeile ersetzt. */
const ALTE_PAKETZEILEN = ["Zwei Branchenpakete enthalten", "Zwei Branchenpakete – sobald verfügbar"];
const einPaketBuchbar = (liste, freigaben) => Object.keys(PAKET_MERKMALE)
  .some((id) => id !== "kern" && paketBuchbar(id, liste, freigaben));
const istPaketzeile = (z) => typeof z === "string" && (ALTE_PAKETZEILEN.includes(z) || / Branchenpakete? nach Wahl inklusive/.test(z));

const AKTUELLE_INKLUSIV_PAKETE = (tarifVon(preisversion(AKTUELLE_PREISVERSION), "enterprise") || {}).paketeInklusive || 0;

/** Leistungszeile zu den in Enterprise enthaltenen Branchenpaketen, passend zum Paketstand (n: Zahl der Inklusivpakete). */
export const branchenpaketeZeile = (liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN, n = AKTUELLE_INKLUSIV_PAKETE) =>
  einPaketBuchbar(liste, freigaben) ? paketZeilen(n).enthalten : paketZeilen(n).bald;

/** Hinweis unter der Paketauswahl des Rechners, passend zum Paketstand. */
export const branchenpaketeHinweis = (liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) => {
  const pv = preisversion(AKTUELLE_PREISVERSION);
  const ent = tarifVon(pv, "enterprise");
  const corp = tarifVon(pv, "corporate");
  const n = ent ? ent.paketeInklusive : 0;
  const nCorp = corp ? corp.paketeInklusive : 0;
  const anzahlText = n === 1 ? "ein Paket" : `${n} Pakete`;
  const corpText = nCorp > 0 ? ` (in Corporate ${nCorp === 1 ? "ein Paket" : `${nCorp} Pakete`})` : "";
  const corpBald = nCorp > 0 ? ` und in Corporate ${nCorp === 1 ? "ein Paket" : `${nCorp} Pakete`}` : "";
  return einPaketBuchbar(liste, freigaben)
    ? `In Enterprise ${n === 1 ? "ist ein Paket" : `sind ${n} Pakete`} nach Kundenwahl enthalten${corpText} — ohne Auswahl die ${n === 1 ? "teuerste" : `${n} teuersten`} berechenbaren. Klinik enthält Pflege ohne Doppelberechnung.`
    : "Branchenpakete sind in Vorbereitung und noch nicht buchbar. Sobald ein Paket buchbar ist, "
      + `gehört in Enterprise ${anzahlText}${corpBald} dazu. `
      + "Kein Paket wird ohne Ihre ausdrückliche Auswahl gebucht.";
};

/** Leistungsliste für die Anzeige: auch ein gespeicherter älterer Tariftext folgt dem Paketstand, und eine nicht
 *  werbefähige Leistung trägt „– in Vorbereitung“ (server/lib/leistungen.mjs). */
export const leistungenAnzeige = (leistungen, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN, n = AKTUELLE_INKLUSIV_PAKETE) =>
  (leistungen || []).map((z) => (istPaketzeile(z) ? branchenpaketeZeile(liste, freigaben, n) : leistungsZeile(z)));

/** Die Stufen einer Preisversion (Zahlen nur aus server/lib/preise.mjs). */
export const stufenFuer = (versionId = AKTUELLE_PREISVERSION) => preisversion(versionId).tarife.map((t) => ({
  id: t.id, name: t.name, grund: t.grund, planerInklusive: t.planerInklusive, standorteInklusive: t.standorteInklusive,
  paketeFrei: t.paketeInklusive, preisversion: versionId,
  ...(t.maxMitarbeiter !== undefined ? { maxMitarbeiter: t.maxMitarbeiter } : {}),
  ...(t.maxMitarbeiterProStandort !== undefined ? { maxMitarbeiterProStandort: t.maxMitarbeiterProStandort } : {}),
  ...(t.kostenloseBetriebsleiter !== undefined ? { kostenloseBetriebsleiter: t.kostenloseBetriebsleiter } : {}),
  leistungen: tarifLeistungen(t.id, t.paketeInklusive, einPaketBuchbar(BRANCHENMODULE, PAKET_FREIGABEN), undefined, preisversion(versionId).funktionen) }));

/** Review L4: Tarifauswahl der Betreiberkonsole — liegt der gespeicherte Tarif nicht in der Preisversion des Betriebs,
 *  eine zusätzliche, gekennzeichnete Option für den aktuellen Wert (sonst springt die Auswahl still auf den ersten Tarif).
 *  null, wenn der Tarif in der Version liegt. */
export const tarifAusserhalb = (tarifId, versionId = AKTUELLE_PREISVERSION) =>
  (stufenFuer(versionId).some((t) => t.id === tarifId) ? null
    : { id: typeof tarifId === "string" ? tarifId : "",
      name: `${typeof tarifId === "string" && tarifId ? tarifId : "ohne Tarif"} (nicht in dieser Preisversion)` });

/** Angebot und Rechner: die aktuelle Preisversion. */
export const STUFEN = stufenFuer(AKTUELLE_PREISVERSION);

/** Stufenhinweis des öffentlichen App-Rechners (W14 M-2, Koordinator 03.12.): dieselbe Ableitung und dieselbe zentrale
 *  Konstante wie die Website (websitePreise, FREIGABE_STAND) — beide öffentlichen Anzeigen sehen gleich aus. null, sobald
 *  die Grundtarife als Preis gelten (alsPreis). */
export const oeffentlicherPreishinweis = (freigabe = FREIGABE_STAND) => {
  const t = websitePreise(freigabe).tarife;
  return t.alsPreis ? null : t.hinweis;
};

/* Kennzeichnung am Betrag (W14 M-2): derselbe Wortlaut wie die Website (website/build.py kennzeichnung) —
   „<Stufe> – noch nicht buchbar“, leer nur für einen buchbaren Block. Unbekannte Stufe = „geplant“ (fail-closed). */
const STUFEN_NAMEN = ["geplant", "technisch verfügbar", "freigegeben", "buchbar"];
const kennzeichnungVon = (b) => {
  const st = b && STUFEN_NAMEN.includes(b.stufe) && !(b.stufe === "buchbar" && b.alsPreis !== true) ? b.stufe : "geplant";
  return st === "buchbar" ? "" : `${st[0].toUpperCase()}${st.slice(1)} – noch nicht buchbar`;
};

/** Kennzeichnungen je Betragsart für die öffentlichen Preisanzeigen der App (aus FREIGABE_STAND über websitePreise). */
export const preisKennzeichnung = (freigabe = FREIGABE_STAND, zustand) => {
  const w = zustand ? websitePreise(freigabe, zustand) : websitePreise(freigabe);
  const paket = (id) => kennzeichnungVon(w.pakete.liste.find((p) => p.id === id));
  /* L2 (fail-closed): die Summe ist erst ein Monatsbetrag, wenn jeder ihrer Teile buchbar ist — Grundtarif, Zusatzplaner,
     Standortstaffel und jedes Paket der Auswahl; sonst trägt sie die Kennzeichnung des ersten nicht buchbaren Teils. */
  const summeFuer = (paketIds = []) => {
    const summe = [w.tarife, w.zusatzPlaner, w.standortStaffel].map(kennzeichnungVon)
      .concat((paketIds || []).map(paket)).find(Boolean) || "";
    return { summe, summeName: summe ? "Geplanter Monatsbetrag" : "Monatsbetrag" };
  };
  return {
    tarife: kennzeichnungVon(w.tarife), zusatzPlaner: kennzeichnungVon(w.zusatzPlaner),
    standortStaffel: kennzeichnungVon(w.standortStaffel), testbetrieb: kennzeichnungVon(w.testbetrieb),
    paket, summeFuer, ...summeFuer(),
    testTage: w.testbetrieb.tage, testKosten: w.testbetrieb.kosten,
  };
};

export const stufeVon = (id) => STUFEN.find((s) => s.id === id) || STUFEN[0];

/* Ein Zugang über die eigene Planung hinaus ist eine bewusste
   Entscheidung — anders als Einstellen oder ein neuer Einsatzort trifft
   ein Betrieb sie absichtlich, und sie darf im Rang nur die Leitung
   treffen (RANG.leitung > RANG.planer in rollenvergabe.mjs). Deshalb
   braucht es dafür keine eigene Bestätigung mehr, wie es sie für
   Standorte einmal gab — die Rollenvergabe sperrt das an der Quelle. */
export const ZUSATZ_PLANER = preisversion(AKTUELLE_PREISVERSION).zusatzPlaner;

/* Ab hier individuelles Angebot: in 2026-12-19 ab 16 gezählten Planern, 5 Standorten oder 501 aktiven Beschäftigten.
   In historischen Versionen (2026-12-11) gilt zusätzlich `zuschlagspflichtigeStandorte`. */
export const KONTAKT_AB_PLANER = preisversion(AKTUELLE_PREISVERSION).individuellAb.planer;
export const KONTAKT_AB_STANDORTE = preisversion(AKTUELLE_PREISVERSION).individuellAb.standorte ?? null;
export const KONTAKT_AB_MITARBEITER = preisversion(AKTUELLE_PREISVERSION).individuellAb.aktiveMitarbeiter ?? null;
export const KONTAKT_AB_ZUSCHLAGSSTANDORTE = preisversion(AKTUELLE_PREISVERSION).individuellAb.zuschlagspflichtigeStandorte ?? null;

/* --------------------------------------------------------------------------
   BRANCHENPAKETE

   Fachliche Erweiterungen über dem Kern, je Betrieb berechnet — nicht je
   Standort und nicht je Kopf. „kern" trägt keinen Aufpreis; es steht in
   der Liste, weil die Merkmalsprüfung (`kann()` in App.jsx) dieselbe
   Liste liest.
   ========================================================================== */
/**
 * Das Angebot der Pakete für Auswahl und Anzeige (Website-Rechner, Konsole).
 * Betreiberentscheidung G9: Nur Zustand 5 (buchbar und abrechenbar) ist
 * wählbar, beworben und mit Preis genannt; die Zielpreise bleiben, gelten
 * aber erst dann. Zustände 1–4: „In Vorbereitung" mit Zustand, ohne Preis.
 */
export function paketeAngebot(liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) {
  return PAKETE_ROH.filter((p) => !p.pflicht).map((p) => {
    const zustand = paketZustand(p.id, liste, freigaben);
    const buchbar = zustand === 5;
    return { id: p.id, name: p.name, zustand, zustandName: PAKET_ZUSTAENDE[zustand],
      nutzbar: paketNutzbar(p.id, liste), buchbar,
      aufpreis: buchbar ? p.aufpreis : null,
      /* E-6 E6-2: unter Zustand 5 kein Betrag, sichtbar „Preis nicht festgelegt“. */
      preisText: buchbar ? `+${p.aufpreis} €` : PREIS_NICHT_FESTGELEGT,
      inVorbereitung: inVorbereitungModule(p, liste).map((x) => x.name) };
  });
}

/** Aus einer Auswahl nur das, was buchbar ist (Rechner, automatische Buchung): Zustand 5. */
export const buchbareAuswahl = (ids, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) =>
  (ids || []).filter((id) => id !== "kern" && PAKETE_ROH.some((p) => p.id === id)
    && paketBuchbar(id, liste, freigaben));

/**
 * Was die gewählten Branchenpakete kosten.
 *
 * Enterprise enthält (Version 2026-12-03) ein Paket, ältere Verträge zwei. Welche,
 * entscheidet der Betrieb nicht — es sind die teuersten der gewählten. Alles andere wäre eine
 * Falle: Wer Pflege und Klinik bucht und Industrie dazunimmt, dürfte
 * sonst schlechter dastehen als vorher.
 *
 * Ein Paket unter Zustand 5 (G9) oder in einem Pilotbetrieb wird nicht
 * berechnet und belegt keinen der freien Plätze; es bleibt in `gewaehlt`
 * (der Bestand verliert nichts) und steht zusätzlich in `nichtBerechnet`.
 *
 * @param ids        gewählte Paket-Kennungen (ohne „kern")
 * @param paketeFrei wie viele davon in der Stufe enthalten sind
 * @param liste      Registry-Stand (Vorgabe: BRANCHENMODULE)
 * @param freigaben  Betreiberfreigaben (Vorgabe: PAKET_FREIGABEN)
 * @param pilot      Pilotbetrieb: nichts wird berechnet
 * @param abrechenbar  Abrechnungsgrund je Paket (Zustimmung oder Vertrag, paketstand.mjs). Vorgabe:
 *                     alles — nur für ein Angebot (Rechner) ohne Betrieb; jede Abrechnung eines
 *                     Betriebs geht über mandantPaketkosten (paketlogik.js) und übergibt den Grund.
 */
export function paketkosten(ids, paketeFrei = 0, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN, pilot = false,
  abrechenbar = () => true, versionId = AKTUELLE_PREISVERSION, inklusivPaket = null) {
  const v = preisversion(versionId);
  /* Alias-IDs (pflegeeinrichtungen → pflege, krankenhaus → klinik) kanonisch auflösen & deduplizieren (keine Doppelberechnung). */
  const kanonischeIds = [...new Set((Array.isArray(ids) ? ids : []).map((id) => kanonischesPaket(id)))];
  /* Preis aus der Version (des Vertrags; im Angebot die aktuelle). */
  const alle = PAKETE_ROH.filter((p) => !p.pflicht && kanonischeIds.includes(p.id))
    .map((p) => ({ ...mitModulstand(p, liste, freigaben), aufpreis: v.pakete[p.id] }));
  const zaehlt = (id) => !pilot && paketBuchbar(id, liste, freigaben) && abrechenbar(id);
  /* Die Rechnung der Pakete steht nur in server/lib/preise.mjs (paketPosten); hier wird sie in die Gruppen der Anzeige sortiert.
     P-4: ein Paket, das ein anderes BERECHNETES Paket enthält (Klinik → Pflege), kostet nichts und belegt keinen
     Inklusivplatz (W14 L-1: das enthaltende Paket muss selbst zählen). */
  const inklNorm = Array.isArray(inklusivPaket)
    ? [...new Set(inklusivPaket.map((id) => kanonischesPaket(id)))]
    : (typeof inklusivPaket === "string" && inklusivPaket !== "" ? kanonischesPaket(inklusivPaket) : inklusivPaket);
  const inklOpt = Array.isArray(inklNorm) ? { inklusivPakete: inklNorm } : { inklusivPaket: inklNorm };
  const posten = paketPosten(v, alle.map((p) => p.id), { inklusive: Math.max(0, paketeFrei), berechenbar: zaehlt, ...inklOpt });
  const anreichern = (f) => posten.filter(f).map((x) => ({
    ...alle.find((p) => p.id === x.id),
    ...(x.status === "angerechnet" ? { angerechnet: true, anrechnung: x.anrechnung, restbetrag: x.betrag } : {}),
  }));
  const frei = anreichern((x) => x.status === "inklusive");
  const zahlend = anreichern((x) => x.status === "berechnet" || x.status === "angerechnet");
  const enthalten = anreichern((x) => x.status.startsWith("in "));
  const nichtBerechnet = anreichern((x) => x.status === "nicht berechnet");
  return {
    gewaehlt: [...frei, ...zahlend, ...enthalten, ...nichtBerechnet], frei, zahlend, enthalten, nichtBerechnet,
    summe: zahlend.reduce((a, p) => a + (p.angerechnet ? p.restbetrag : (p.aufpreis || 0)), 0), preisversion: v.id,
  };
}

/**
 * Der Monatspreis aus den drei — mit Paketen vier — Bausteinen. Die Arithmetik steht nur in der Preisquelle
 * (server/lib/preise.mjs preisRechnen); diese Funktion übersetzt Eingabe und Ergebnis für den Rechner.
 *
 * @param stufe            ein Eintrag aus STUFEN bzw. stufenFuer(version) — bestimmt Tarif und Preisversion, nicht die Zahlen
 * @param planerGesamt     Planer-Zugänge insgesamt, nicht nur die zusätzlichen
 * @param standortPersonen Personenzahl je Standort, beliebige Reihenfolge
 * @param paketIds         gewählte Branchenpakete
 * @param liste            Registry-Stand (Vorgabe: BRANCHENMODULE)
 * @param freigaben        Betreiberfreigaben je Paket (Vorgabe: PAKET_FREIGABEN)
 * @param pilot            kostenloser Pilotbetrieb: keine Paketpreise
 */
export function preisFuer(stufe, planerGesamt, standortPersonen, paketIds = [], liste = BRANCHENMODULE,
  freigaben = PAKET_FREIGABEN, pilot = false, inklusivPakete = null, betriebsleiter = 0) {
  const versionId = stufe.preisversion || AKTUELLE_PREISVERSION;
  const tarif = tarifVon(preisversion(versionId), stufe.id);
  const inklListe = Array.isArray(inklusivPakete)
    ? inklusivPakete
    : (typeof inklusivPakete === "string" && inklusivPakete !== "" ? [inklusivPakete] : null);
  const pakete = paketkosten(paketIds, tarif ? tarif.paketeInklusive : (stufe.paketeFrei || 0), liste, freigaben, pilot, undefined, versionId, inklListe);
  const rechnung = preisRechnen(versionId, { tarif: stufe.id, planer: planerGesamt, betriebsleiter, standortPersonen,
    pakete: pakete.gewaehlt.map((p) => p.id),
    ...(inklListe !== null ? { inklusivPakete: inklListe } : {}),
    berechenbar: (id) => !pilot && paketBuchbar(id, liste, freigaben) });
  const planerPosten = rechnung.posten.find((x) => x.art === "planer");
  const zuschlagPosten = rechnung.posten.filter((x) => x.art === "standort").map((x) => ({
    personen: x.personen ?? null,
    menge: x.menge ?? 1,
    einzel: x.einzel ?? x.betrag,
    zuschlag: x.betrag,
  }));
  const zuschlaege = { posten: zuschlagPosten, summe: zuschlagPosten.reduce((a, x) => a + x.zuschlag, 0) };
  return { stufe, planerGesamt, zusatzPlaner: planerPosten ? planerPosten.menge : 0, summePlaner: planerPosten ? planerPosten.betrag : 0,
    zuschlaege, pakete, summePakete: pakete.summe, gesamt: rechnung.gesamt, kontaktEmpfohlen: rechnung.individuellesAngebot, rechnung };
}

/**
 * Die kleinste Stufe, die Planer, Standorte und aktive Beschäftigte (inkl. Standortgrenze ab 2 Standorten) trägt.
 * Delegiert an `passenderTarif(AKTUELLE_PREISVERSION, ...)` in server/lib/preise.mjs.
 */
export function passendeStufe(planerGesamt, standortPersonen = undefined, betriebsleiter = 0) {
  if (standortPersonen === undefined) {
    return STUFEN.find((s) => s.id !== "individual" && typeof s.planerInklusive === "number" && planerGesamt <= s.planerInklusive)
      || STUFEN.find((s) => s.id === "corporate")
      || STUFEN[STUFEN.length - 1];
  }
  const res = passenderTarif(AKTUELLE_PREISVERSION, { planer: planerGesamt, standortPersonen, betriebsleiter });
  return STUFEN.find((s) => s.id === res.tarif) || STUFEN[STUFEN.length - 1];
}
