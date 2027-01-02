/* ==========================================================================
   BRANCHENKATALOG — Erweiterungspunkt des Regelregisters (WP-19, Kern)

   Branchenregeln sind Einträge im einen Regelregister (src/regelregister.js
   nimmt REGELN_BRANCHEN in REGELN auf), keine zweite Prüfmaschine
   (docs/REGELWERK-REGISTRY.md, Abschnitte 1 und 11). Diese Datei liegt im
   Server, weil auch der Server Branchenbefunde bewerten wird und das
   Serverbild nur server/ enthält.

   Bis zur Nutzerentscheidung gilt für jede Branchenregel:
     - pruefstatus "provisional", kein Regelstand, höchstens „hinweis"
       (branchenregel() erzwingt es, pruefeBranchenkatalog() prüft es);
     - sie gehört zu genau einem Modul (`modul`) und nennt einen
       Branchenbereich (`scope.branche`);
     - sie wirkt nur, wenn das Modul im Betrieb aktiv ist (modulAktiv) —
       Ausschalten des Moduls schaltet ihre Befunde ab;
     - ein Befund aus ihr sperrt nie (Befundart „branche", BRANCHEN_BEFUNDART).

   Gerechnet wird mit den Regelarten des Baukastens (zaehlregel, grenzregel,
   besetzungsregel, paarregel). alsEinteilungsBefund() übersetzt das Ergebnis
   in die Form von einteilungsBefunde (server/lib/fachpruefung.mjs, WP-22).

   ANDOCKPUNKTE (alle drei in diesem Stand umgesetzt):
     A1  Umgesetzt: BEFUND_KATALOG (server/lib/bestaetigungen.mjs) übernimmt
         BRANCHEN_BEFUNDART (...BRANCHEN_BEFUNDART).
     A2  Umgesetzt: einteilungsBefunde (server/lib/fachpruefung.mjs) hängt die
         Befunde aktiver Module über branchenBefunde (server/lib/branchenbefunde.mjs) an.
     A3  Umgesetzt: Der Regelbaukasten liegt serverfähig in
         server/lib/regelbaukasten.mjs (erweitert: regelbaukasten-erweitert.mjs).
   ========================================================================== */
/* Gegenseitiger Import mit der Registry: beide lesen einander nur in
   Funktionen, nie beim Laden. */
import { modulVon } from "./branchenmodule.mjs";

/**
 * Ein Registereintrag einer Branchenregel — Felder wie in
 * docs/REGELWERK-REGISTRY.md, Abschnitt 3, dazu `modul`.
 * @typedef {{
 *   id: string, modul: string, bezeichnung: string, typ: string, ebene: "bund"|"land"|"tarif"|"betrieb",
 *   quelle?: string|null, fundstelle?: string|null, quellenURL?: string|null, gueltigAb: string|null, gueltigBis: string|null,
 *   pruefstatus: string, geprueftAm: string|null, regelstand: string|null, art: string|null, folge: string|null,
 *   scope: { branche: string[]|string|null, bundesland: any, beschaeftigungsmodell: any },
 *   hoechsteStufe: "hinweis"|"achtung"|"recht"|null, parameter?: any, pruefhinweis: string, laufzeit?: any,
 * }} Branchenregel
 */

/**
 * Ergebnis einer Regelauswertung (Regelbaukasten, pruefeRegel).
 * Beide Formen werden gelesen: die kurze ({ zustand, stufe, text }) und die des
 * Baukastens ({ status, befund: { stufe }, text }, src/regelbaukasten.js).
 * @typedef {{ zustand?: "erfuellt"|"verletzt"|"offen"|"nicht_anwendbar", status?: string, stufe?: string|null,
 *   befund?: { stufe?: string } | null, text?: string }} RegelErgebnis
 */

/**
 * Ein Befund in der Form von einteilungsBefunde.
 * @typedef {{ regel: "branche", regelId: string, modul: string, stufe: string, text: string, quelle: string, art: "branche", offen?: boolean }} BranchenBefund
 */

/** Die Befundart für BEFUND_KATALOG (Andockpunkt A1): Hinweis, sperrt nicht. */
export const BRANCHEN_BEFUNDART = Object.freeze({
  branche: Object.freeze({ text: "Vorgabe eines Branchenmoduls (vorläufig)", quelle: "Branchenmodul", stufe: "hinweis", sperrt: false }),
});

const OHNE_SCOPE = { branche: null, bundesland: null, beschaeftigungsmodell: null };

/** Die 8 aktiven Z5-Branchenpakete (gespiegelt gegen PAKET_FREIGABEN in paketstand.mjs). */
export const AKTIVE_BRANCHEN_Z5 = Object.freeze([
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const VERBOTENE_REGEL_IDS = new Set(["__proto__", "constructor", "prototype"]);
const ERLAUBTE_REGELARTEN = new Set([
  "zaehlregel", "grenzregel", "besetzungsregel", "paarregel",
  "musterregel", "blockregel", "verteilungsregel", "wunschregel",
]);
const ERLAUBTE_EBENEN = new Set(["bund", "land", "tarif", "betrieb"]);

function tiefFrieren(x) {
  if (!x || typeof x !== "object") return x;
  if (Array.isArray(x)) {
    for (const e of x) tiefFrieren(e);
  } else {
    for (const v of Object.values(x)) tiefFrieren(v);
  }
  return Object.freeze(x);
}

/**
 * Baut einen Registereintrag für eine Branchenregel. Prüfstatus, Regelstand
 * und Stufendeckel lassen sich hier nicht überschreiben: Eine Branchenregel
 * wird erst mit Nutzerentscheidung und Primärquellenprüfung aufgewertet —
 * dann ausdrücklich, nicht über diesen Helfer.
 * @param {Omit<Partial<Branchenregel>, "scope"> & { scope?: Partial<Branchenregel["scope"]>, id: string, modul: string, typ: string, bezeichnung: string, ebene: any, pruefhinweis: string }} e
 * @returns {Branchenregel}
 */
export function branchenregel(e) {
  const scopeIn = e.scope || {};
  const brancheIn = Array.isArray(scopeIn.branche) ? [...scopeIn.branche] : (scopeIn.branche ?? null);
  const regel = /** @type {Branchenregel} */ ({
    gueltigAb: null, gueltigBis: null, art: null, folge: null, quelle: null, fundstelle: null, ...e,
    pruefstatus: "provisional", geprueftAm: null, regelstand: null, hoechsteStufe: "hinweis",
    scope: { ...OHNE_SCOPE, ...scopeIn, branche: brancheIn },
  });
  return tiefFrieren(regel);
}

/**
 * Die Branchenregeln. Leer, bis der Nutzer die Fachfragen je Modul
 * entschieden hat (Entscheidungsmatrix WP-19). Jeder Eintrag entsteht mit
 * branchenregel() und hat Testfälle (knapp darunter, genau, knapp darüber,
 * Daten fehlen) in pruefungen/modul-<id>.test.js.
 * @type {readonly Branchenregel[]}
 */
export const REGELN_BRANCHEN = Object.freeze([
  /* Industrie — anlagen (Matrix A3 a). Der Wert 1 ist nur die Vorlage: Die
     Regelinstanz je Dienst trägt den Bedarf aus der Mindestbesetzung der
     laufenden Anlagen (anlagenRegel, server/lib/modul-anlagen.mjs). */
  branchenregel({ id: "ANLAGEN-BESETZUNG-01", modul: "anlagen", typ: "besetzungsregel",
    bezeichnung: "Mindestbesetzung der laufenden Anlagen", ebene: "betrieb",
    scope: { branche: ["produktion", "industrie", "logistik"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "betriebsmittel.mindestBesetzung" },
    pruefhinweis: "Mindestbesetzung je Anlage legt der Betrieb nach seiner Gefährdungsbeurteilung fest (§ 5 ArbSchG); keine Rechtsvorschrift mit festen Zahlen. Stufe nach Nutzerentscheidung G4." }),
  /* Industrie — maschinenqual. Die Instanz je Anlage verlangt „anlage:<id>“ in der
     Mindestbesetzung der Anlage (maschinenqualBefunde, server/lib/modul-maschinenqual.mjs). */
  branchenregel({ id: "MASCHQUAL-BESETZUNG-01", modul: "maschinenqual", typ: "besetzungsregel",
    bezeichnung: "Qualifizierte Besetzung der laufenden Anlagen", ebene: "betrieb",
    scope: { branche: ["produktion", "industrie", "logistik"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "anlage", min: 1 }], bedarfAus: "betriebsmittel.mindestBesetzung" },
    pruefhinweis: "Unterweisung und Beauftragung nach § 12 BetrSichV und § 12 ArbSchG; ob fehlende Qualifikation nur Hinweis oder bestätigungspflichtig ist, entscheidet der Nutzer (G4). Quellen an der Primärquelle prüfen." }),
  /* Klinik — geteilterdienst (Matrix T1 a, T2 b). Branchen, in denen geteilte Dienste üblich sind. */
  branchenregel({ id: "GETEILT-RUHE-01", modul: "geteilterdienst", typ: "grenzregel",
    bezeichnung: "Ruhezeit ab Ende des zweiten Abschnitts eines geteilten Dienstes", ebene: "bund",
    quelle: "ArbZG", fundstelle: "§ 5 Abs. 1", quellenURL: "https://www.gesetze-im-internet.de/arbzg/__5.html",
    scope: { branche: ["klinik", "pflege", "ambulante_pflege", "rettung", "gastronomie", "handel", "reinigung", "sonstiges"] },
    parameter: { groesse: "Ruhezeit in Stunden", mindestens: 11 },
    pruefhinweis: "Elf Stunden Ruhe nach Ende der täglichen Arbeitszeit (§ 5 Abs. 1 ArbZG); dass die Lücke zwischen den Abschnitten keine Ruhezeit ist, an der Primärquelle und Rechtsprechung prüfen. Abweichungen nach Tarif (§ 7 ArbZG) kennt die Regel nicht." }),
  branchenregel({ id: "GETEILT-SPANNE-01", modul: "geteilterdienst", typ: "grenzregel",
    bezeichnung: "Höchstspanne eines geteilten Dienstes", ebene: "betrieb",
    scope: { branche: ["klinik", "pflege", "ambulante_pflege", "rettung", "gastronomie", "handel", "reinigung", "sonstiges"] },
    parameter: { groesse: "Spanne in Stunden", hoechstens: 24, grenzeAus: "modulParameter.hoechstSpanneStunden" },
    pruefhinweis: "Die Grenze trägt der Betrieb nach Tarif oder Betriebsvereinbarung ein; ohne Eintrag gilt keine. Keine Rechtsvorschrift mit fester Zahl bekannt (zu prüfen)." }),
  /* Klinik — funktionsdienst (Matrix F2 a). Hinweise, nie Sperren; die Sollbesetzung trägt der Betrieb. */
  branchenregel({ id: "FUNKTION-BESETZUNG-01", modul: "funktionsdienst", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung eines Funktionsbereichs", ebene: "betrieb", scope: { branche: ["klinik"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "funktionsbereiche.soll" },
    pruefhinweis: "Die Sollbesetzung je Funktionsbereich legt der Betrieb fest; keine Rechtsvorschrift mit festen Zahlen bekannt (zu prüfen). Stufe nach Nutzerentscheidung F2." }),
  branchenregel({ id: "FUNKTION-QUAL-01", modul: "funktionsdienst", typ: "besetzungsregel",
    bezeichnung: "Qualifikation für einen Funktionsbereich", ebene: "betrieb", scope: { branche: ["klinik"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "funktionsbereiche.qualifikationen" },
    pruefhinweis: "Welche Qualifikation ein Funktionsbereich verlangt, trägt der Betrieb ein und belegt sie (Fortbildung, Einweisung); verbindlich erst mit geprüfter, versionierter Regelgrundlage (F2 a). Stufe nach Nutzerentscheidung." }),
  /* Klinik — rotation (Matrix X2 a). Eine Person ist höchstens in einer Einheit eingesetzt; Überschneidung ist ein Hinweis. */
  branchenregel({ id: "ROTATION-UEBERSCHNEIDUNG-01", modul: "rotation", typ: "grenzregel",
    bezeichnung: "Gleichzeitige Einsätze einer Person in verschiedenen Einheiten", ebene: "betrieb",
    scope: { branche: ["klinik", "pflege", "rettung", "komplexe_wechselschicht"] },
    parameter: { groesse: "Einsätze gleichzeitig je Person", hoechstens: 1 },
    pruefhinweis: "Eine Person kann an einem Tag nur in einer Einheit eingesetzt sein; die Überschneidung wird als Hinweis gemeldet. Keine Rechtsvorschrift mit Zahl; Stufe nach Nutzerentscheidung X2." }),
  /* Klinik — bereitschaftsdienst (Matrix R4 a). Die Grenze trägt der Betrieb; im Code steht keine Zahl. */
  branchenregel({ id: "BEREIT-HOECHST-01", modul: "bereitschaftsdienst", typ: "grenzregel",
    bezeichnung: "Höchstarbeitszeit je Woche einschließlich Bereitschaft", ebene: "betrieb",
    scope: { branche: ["klinik", "pflege", "rettung", "komplexe_wechselschicht"] },
    parameter: { groesse: "Arbeitszeit je Woche in Stunden", grenzeAus: "modulParameter.hoechstArbeitszeitStunden" },
    pruefhinweis: "Die Höchstarbeitszeit (ArbZG § 3, Ausgleichszeitraum) ist an der Primärquelle zu prüfen; der Betrieb trägt die Grenze ein, ohne Eintrag keine Prüfung. Bereitschaft wird als Arbeitszeit gezählt (R2 c), Rufbereitschaft nur mit Inanspruchnahme." }),
  branchenregel({ id: "BEREITSCHAFT-RUHE-01", modul: "bereitschaftsdienst", typ: "grenzregel",
    bezeichnung: "Ruhezeit nach Inanspruchnahme einer Bereitschaft", ebene: "betrieb",
    scope: { branche: ["klinik", "pflege", "rettung", "komplexe_wechselschicht"] },
    parameter: { groesse: "Ruhezeit nach Inanspruchnahme in Stunden", grenzeAus: "modulParameter.ruhezeitNachEinsatzStunden" },
    pruefhinweis: "Der Betrieb trägt die erforderliche Ruhezeit selbst ein (0 = keine Prüfung); im Code steht kein fester Tarif- oder Rechtswert. Gesetzliche Vorgaben und Abweichungen sind an der Primärquelle zu prüfen. Höchstens Hinweis, Aufwertung auf „achtung“ nur über geprüften betrieblichen Regelwert (G4/G5)." }),
  /* Sicherheit — posten (Matrix P3 a). Die Instanzen tragen Soll und Qualifikation des Postens (modul-posten.mjs). */
  branchenregel({ id: "POSTEN-BESETZUNG-01", modul: "posten", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung eines Postens", ebene: "betrieb", scope: { branche: ["sicherheit", "werk_objektschutz", "reinigung"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "objekte.posten.soll" },
    pruefhinweis: "Die Sollbesetzung je Posten legt der Betrieb fest (Auftrag, Gefährdungsbeurteilung); keine Rechtsvorschrift mit festen Zahlen. Stufe nach Nutzerentscheidung G4." }),
  branchenregel({ id: "POSTEN-QUAL-01", modul: "posten", typ: "besetzungsregel",
    bezeichnung: "Qualifikation für einen Posten", ebene: "betrieb", scope: { branche: ["sicherheit", "werk_objektschutz", "reinigung"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "objekte.posten.qualifikationen" },
    pruefhinweis: "Welche Qualifikation ein Posten verlangt, trägt der Betrieb ein; ob die Sachkunde nach § 34a GewO für die Tätigkeit vorgeschrieben ist (Absatz 1a), an der Primärquelle und im Einzelfall prüfen. Stufe nach Nutzerentscheidung G4." }),
  /* Pflege — pflegequal (Q3 b, W21-P): Struktur der Besetzungsprüfung ohne feste Personalschlüssel. Die Mindestwerte (Fachkräfte,
     Pflegekräfte je Dienst) trägt der Betrieb als Moduleinstellung ein (pflegequalBefunde, server/lib/modul-pflegequal.mjs);
     leer (0) = keine Prüfung. Betreuungskräfte (§ 43b SGB XI) zählen nie mit. */
  branchenregel({ id: "PFLEGEQUAL-BESETZUNG-01", modul: "pflegequal", typ: "besetzungsregel",
    bezeichnung: "Mindestbesetzung nach Qualifikationsniveau", ebene: "betrieb", scope: { branche: ["pflege", "klinik", "ambulante_pflege"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "einstellungen.branchenmodule.pflegequal.parameter" },
    pruefhinweis: "Die Mindestwerte legt der Betrieb nach seinem Versorgungsvertrag und Landesrecht fest (Personalbemessung, Fachkraftanteil — Quelle je Betrieb zu prüfen; PeBeM § 113c SGB XI nur vollstationär, PpUGV/PPP-RL nur Krankenhaus je Einrichtung, nicht auf ambulante Pflege übertragbar); keine feste Zahl im Code, leer = keine Prüfung. Höchstens Hinweis (Deckel), Stufe nach Nutzerentscheidung G4." }),
  /* Pflege — bereichsplan (Matrix B1 b, B3 a: auch die Wachabteilung im Rettungsdienst). */
  branchenregel({ id: "BEREICH-BESETZUNG-01", modul: "bereichsplan", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung eines Bereichs", ebene: "betrieb", scope: { branche: ["pflege", "klinik", "rettung", "feuerwehr"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "einheiten.bereiche.soll" },
    pruefhinweis: "Die Sollbesetzung je Bereich legt der Betrieb fest (Pflegeschlüssel, Rettungsmittel nach Landesrecht — zu prüfen); keine feste Zahl im Code. Stufe nach Nutzerentscheidung G4." }),
  /* Ambulante Pflege — tourenplan (W-BP-AMB, BE-12 P0.2). */
  branchenregel({ id: "TOUREN-BESETZUNG-01", modul: "tourenplan", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung einer Tour", ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "touren.sollbesetzung" },
    pruefhinweis: "Die Sollbesetzung je Tour legt der Betrieb anhand seines Versorgungsauftrags fest; keine gesetzlichen oder tariflichen Zahlen im Code. Ausschließlich vorläufiger Hinweis, sperrt nie." }),
  branchenregel({ id: "TOUREN-QUAL-01", modul: "tourenplan", typ: "besetzungsregel",
    bezeichnung: "Pflichtqualifikation für eine Tour", ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "touren.pflichtqualifikationen" },
    pruefhinweis: "Erforderliche Qualifikationen je Tour (etwa Fachkraft, Führerschein) trägt der Betrieb ein; gesetzliche und vertragliche Vorgaben (z. B. SGB XI, Landesrahmenverträge) sind je Betrieb an der Primärquelle zu prüfen. Ausschließlich vorläufiger Hinweis, sperrt nie." }),
  branchenregel({ id: "TOUREN-WEGEZEIT-01", modul: "tourenplan", typ: "grenzregel",
    bezeichnung: "Zeitfenster-Überschneidung und Fahrzeitpuffer zwischen Touren", ebene: "betrieb",
    scope: { branche: ["ambulante_pflege", "pflege"] },
    parameter: { groesse: "Fahrzeitpuffer in Minuten", grenzeAus: "touren.fahrzeitpufferMinuten" },
    pruefhinweis: "Den Fahrzeitpuffer je Tour in Minuten legt der Betrieb fest; keine gesetzlichen oder tariflichen Fahrzeitwerte im Code. Zeitfenster-Überschneidungen und zu knappe Übergänge werden ausschließlich als vorläufiger Hinweis gemeldet und sperren nie." }),
  /* Logistik — lagerwellen (W-BP-LOG, BE-12 P0.2). */
  branchenregel({ id: "LAGER-BESETZUNG-01", modul: "lagerwellen", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung und Doppelbuchung einer Verladewelle", ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "lagerbereiche.wellen.soll" },
    pruefhinweis: "Sollbesetzung je Verladewelle legt der Betrieb fest; keine gesetzlichen oder tariflichen Zahlen. Zeitliche Doppelbuchungen werden als betrieblicher Hinweis gemeldet und sperren nie." }),
  branchenregel({ id: "LAGER-QUAL-01", modul: "lagerwellen", typ: "besetzungsregel",
    bezeichnung: "Erforderliche Nachweise für eine Verladewelle", ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "lagerbereiche.wellen.qualifikationen" },
    pruefhinweis: "Erforderliche Nachweise (z. B. Flurförderzeug/Staplerschein, ADR Gefahrgut, Ladungssicherung) trägt der Betrieb ein; keine festen gesetzlichen Zahlen im Code. Vorläufiger Hinweis, sperrt nie." }),
  branchenregel({ id: "LAGER-SPITZENLAST-01", modul: "lagerwellen", typ: "besetzungsregel",
    bezeichnung: "Spitzenlast-Verladewelle und Rampenkapazität", ebene: "betrieb",
    scope: { branche: ["logistik", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "lagerbereiche.wellen.spitzenlast" },
    pruefhinweis: "Meldet unterdeckte Spitzenlast-Wellen sowie mehr zeitgleiche Wellen als hinterlegte Rampen/Tore. Ausschließlicher Betriebshinweis, sperrt nie." }),
  /* Werk- & Objektschutz — revierkontrolle (W-BP-WERK, BE-12 P0.2). */
  branchenregel({ id: "REVIER-BESETZUNG-01", modul: "revierkontrolle", typ: "besetzungsregel",
    bezeichnung: "Sollbesetzung eines Reviers", ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "reviere.sollbesetzung" },
    pruefhinweis: "Die Sollbesetzung je Revier legt der Betrieb nach Auftrag und Gefährdungsbeurteilung fest; keine Rechtsvorschrift mit festen Zahlen. Stufe nach Nutzerentscheidung (G4)." }),
  branchenregel({ id: "REVIER-QUAL-01", modul: "revierkontrolle", typ: "besetzungsregel",
    bezeichnung: "Qualifikation für ein Revier", ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "qual", min: 1 }], bedarfAus: "reviere.qualifikationen" },
    pruefhinweis: "Welche Qualifikation ein Revier verlangt, trägt der Betrieb ein; ob die Sachkunde nach § 34a GewO für die Tätigkeit vorgeschrieben ist, an der Primärquelle und im Einzelfall prüfen. Keine festen Rechtszahlen im Code." }),
  branchenregel({ id: "REVIER-INTERVALL-01", modul: "revierkontrolle", typ: "grenzregel",
    bezeichnung: "Kontrollintervall, Pflicht-Kontrollpunkte und zeitliche Überschneidungen", ebene: "betrieb",
    scope: { branche: ["werk_objektschutz", "sicherheit"] },
    parameter: { groesse: "Kontrollintervall in Minuten", mindestens: 15, hoechstens: 1440, bedarfAus: "reviere.kontrollintervallMinuten" },
    pruefhinweis: "Kontrollintervalle und Pflicht-Kontrollpunkte legt der Betrieb nach Auftrag und Gefährdungsbeurteilung fest; keine Rechtsvorschrift mit festen Zahlen. Hinweise sperren nie." }),
  /* Komplexe Wechselschicht — wechselschicht (W-BP-WECHSEL, BE-12 P0.2). */
  branchenregel({ id: "WECHSEL-ROTATION-01", modul: "wechselschicht", typ: "musterregel",
    bezeichnung: "Rückwärtswechsel in einer Wechselschichtgruppe", ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { art: "verbotenFolge", von: ["N"], dann: ["F", "S"], verboten: [["N", "S"], ["N", "F"], ["S", "F"]] },
    pruefhinweis: "Vorwärts wechselnde Folgen (Früh → Spät → Nacht) gelten als verträglicher; im Code steht keine feste gesetzliche Zahl. Nur vorläufiger Hinweis des Betriebs (nie Sperre)." }),
  branchenregel({ id: "WECHSEL-GRUPPE-01", modul: "wechselschicht", typ: "besetzungsregel",
    bezeichnung: "Soll-Gruppenstärke und Wochenendverteilung", ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { anforderungen: [{ art: "anzahl", min: 1 }], bedarfAus: "wechselgruppen.sollGruppenstaerke" },
    pruefhinweis: "Soll-Gruppenstärke und Ziel-Wochenendquote legt der Betrieb selbst fest; keine Rechts- oder Tarifzahl im Code. Nur vorläufiger Hinweis (nie Sperre)." }),
  branchenregel({ id: "WECHSEL-NACHTBLOCK-01", modul: "wechselschicht", typ: "grenzregel",
    bezeichnung: "Betriebliche Obergrenze aufeinanderfolgender Nachtschichten", ebene: "betrieb",
    scope: { branche: ["komplexe_wechselschicht", "produktion"] },
    parameter: { groesse: "Nachtschichten in Folge", grenzeAus: "wechselgruppen.maxNachtschichtfolge" },
    pruefhinweis: "Betriebliche Vorgabe (1–14, null = keine Vorgabe); keine gesetzliche Zahl im Code (§ 6 Abs. 1 ArbZG nennt keine Zahl). Nur vorläufiger Hinweis (nie Sperre)." }),
]);

/**
 * Selbstprüfung des Katalogs (Vertrag) — ergänzt pruefeRegister im
 * Regelregister. Leere Liste heißt: stimmig.
 * @param {readonly any[]} [liste]
 * @param {{ pruefePaketAbdeckung?: boolean }} [opt]
 * @returns {string[]}
 */
export function pruefeBranchenkatalog(liste = REGELN_BRANCHEN, { pruefePaketAbdeckung = false } = {}) {
  if (!Array.isArray(liste)) return ["Branchenkatalog: Liste fehlt oder ist keine Liste"];
  const m = [];
  const geseheneIds = new Set();
  for (const r of liste) {
    const wo = r && typeof r.id === "string" && r.id.trim() ? r.id.trim() : "(ohne Kennung)";
    if (!r || typeof r.id !== "string" || !r.id.trim() || VERBOTENE_REGEL_IDS.has(r.id.trim())) {
      m.push(`${wo}: Kennung (id) fehlt oder ist unzulässig`);
    } else if (geseheneIds.has(r.id.trim())) {
      m.push(`${wo}: doppelte Kennung im Branchenkatalog`);
    } else {
      geseheneIds.add(r.id.trim());
    }
    const mod = r ? modulVon(r.modul) : null;
    if (!mod) { m.push(`${wo}: Modul „${r && r.modul}" unbekannt`); continue; }
    if (!ERLAUBTE_REGELARTEN.has(r.typ)) m.push(`${wo}: Regelart (typ) „${r.typ}" unbekannt`);
    if (!ERLAUBTE_EBENEN.has(r.ebene)) m.push(`${wo}: Ebene „${r.ebene}" unbekannt`);
    if (typeof r.bezeichnung !== "string" || !r.bezeichnung.trim()) m.push(`${wo}: Bezeichnung fehlt`);
    const b = r.scope && r.scope.branche;
    const branchenListe = Array.isArray(b) ? b : (typeof b === "string" ? [b] : null);
    if (!branchenListe || !branchenListe.length || branchenListe.some((x) => typeof x !== "string" || !x.trim())) {
      m.push(`${wo}: Branchenbereich (scope.branche) fehlt`);
    } else if (pruefePaketAbdeckung && Array.isArray(mod.pakete)) {
      for (const mp of mod.pakete) {
        if (!branchenListe.includes(mp)) m.push(`${wo}: Branchenbereich deckt Paket „${mp}" nicht ab`);
      }
    }
    if (r.pruefstatus !== "provisional" && r.pruefstatus !== "watchlist" && r.pruefstatus !== "deprecated")
      m.push(`${wo}: vorläufig muss die Regel bleiben, bis der Nutzer entschieden hat`);
    if (r.regelstand) m.push(`${wo}: vorläufig — gehört zu keinem Regelstand`);
    if (r.hoechsteStufe !== "hinweis") m.push(`${wo}: höchste Stufe muss „hinweis" sein`);
    if (r.laufzeit !== undefined && r.laufzeit !== null) m.push(`${wo}: laufzeit ist für Branchenregeln nicht zulässig`);
    if (r.art) m.push(`${wo}: Befundart des Bestands (art) ist für Branchenregeln nicht zulässig`);
    if (typeof r.pruefhinweis !== "string" || !r.pruefhinweis.trim()) m.push(`${wo}: Prüfhinweis fehlt`);
  }
  return m;
}

const RANG = { hinweis: 1, achtung: 2, recht: 3 };

/**
 * Stufe, die eine Branchenregel einem Befund höchstens geben darf — die
 * Serverfassung von begrenzeStufe (src/regelregister.js) für diesen Katalog.
 * Vorläufig → höchstens Hinweis; beobachtet, abgelöst, unbekannt → kein Befund.
 * @param {any} r
 * @param {string|null|undefined} stufe
 * @returns {string|null}
 */
export function stufeFuerBranchenregel(r, stufe) {
  if (!r || (r.pruefstatus !== "provisional" && r.pruefstatus !== "verified")) return null;
  if (stufe == null || !RANG[stufe]) return null;
  const deckel = r.pruefstatus === "provisional" ? "hinweis" : (r.hoechsteStufe || "hinweis");
  return RANG[stufe] > RANG[deckel] ? deckel : stufe;
}

/**
 * Übersetzt das Ergebnis einer Regelauswertung in einen Befund der Form von
 * einteilungsBefunde. Erfüllt oder nicht anwendbar → null. Nicht bewertbar
 * („offen") → Hinweis mit `offen: true`, nie „erfüllt".
 * @param {any} r Branchenregel
 * @param {RegelErgebnis} ergebnis
 * @returns {BranchenBefund|null}
 */
export function alsEinteilungsBefund(r, ergebnis) {
  if (!r || !ergebnis) return null;
  const zustand = ergebnis.zustand || ergebnis.status;
  if (zustand !== "verletzt" && zustand !== "offen") return null;
  const offen = zustand === "offen";
  const roh = ergebnis.stufe || (ergebnis.befund && ergebnis.befund.stufe) || "hinweis";
  const stufe = stufeFuerBranchenregel(r, offen ? "hinweis" : roh);
  if (!stufe) return null;
  /** @type {BranchenBefund} */
  const b = { regel: "branche", regelId: r.id, modul: r.modul, stufe,
    text: String(ergebnis.text || r.bezeichnung || "").slice(0, 300),
    quelle: r.quelle ? `${r.quelle}${r.fundstelle ? " " + r.fundstelle : ""} (vorläufig)` : "Vorgabe des Betriebs (vorläufig)",
    art: "branche" };
  if (offen) b.offen = true;
  return b;
}
