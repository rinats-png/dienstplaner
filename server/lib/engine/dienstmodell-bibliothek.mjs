/* ==========================================================================
   P0-B — Dienstmodellbibliothek (SSOT, § 5.1)

   Enthält 15 kuratierte Dienstmodelle (die 9 bestehenden Vorlagen aus
   src/lib/fachlogik.js bit-identisch in ihren Kernfeldern + 6 neue Modelle für
   1/2/3/4/5-Schicht, Teilkonti, Vollkonti, 10h, geteilten Dienst, Bereitschaft
   und Rufbereitschaft, fest/flex/misch) sowie bestandAlsModell(m) ("bestand")
   als Referenzkandidat. Keine Erfindung von Tarifen, Zuschlägen oder Preisen.
   ========================================================================== */
import { dauer, pauseGenuegt, pausePflicht, pausenAnwesenheit } from "../regelwerk.mjs";
import { ohneZeiten } from "../schutzpruefung.mjs";

const tief = (x) => {
  if (!x || typeof x !== "object") return x;
  if (Array.isArray(x)) return Object.freeze(x.map(tief));
  const out = {};
  for (const k of Object.keys(x)) out[k] = tief(x[k]);
  return Object.freeze(out);
};

/** Zeitvorlagen für die Bibliothek (Server-eigenständig, keine Browser-Imports). */
export const DIENST_VORLAGEN_BIBLIOTHEK = tief({
  F:   { name: "Frühdienst",          kurz: "F",   start: "06:00", ende: "14:00", pause: 0,  farbe: "#1D4ED8" },
  S:   { name: "Spätdienst",          kurz: "S",   start: "14:00", ende: "22:00", pause: 0,  farbe: "#B03A0A" },
  N:   { name: "Nachtdienst",         kurz: "N",   start: "22:00", ende: "06:00", pause: 0,  farbe: "#7C3AED" },
  F9:  { name: "Frühdienst",          kurz: "F",   start: "06:00", ende: "15:45", pause: 0,  farbe: "#1D4ED8" },
  S9:  { name: "Spätdienst",          kurz: "S",   start: "13:45", ende: "23:30", pause: 0,  farbe: "#B03A0A" },
  N9:  { name: "Nachtdienst",         kurz: "N",   start: "21:30", ende: "07:15", pause: 0,  farbe: "#7C3AED" },
  T10: { name: "Tagdienst 10 h",      kurz: "T10", start: "07:00", ende: "17:45", pause: 45, farbe: "#1D4ED8" },
  T12: { name: "Tagdienst",           kurz: "T",   start: "06:00", ende: "18:00", pause: 0,  farbe: "#1D4ED8" },
  N12: { name: "Nachtdienst",         kurz: "N",   start: "18:00", ende: "06:00", pause: 0,  farbe: "#7C3AED" },
  V24: { name: "24-Stunden-Dienst",   kurz: "V",   start: "07:00", ende: "07:00", pause: 0,  farbe: "#2C6B63", bereitschaft: true },
  Z:   { name: "Zwischendienst",      kurz: "Z",   start: "09:00", ende: "17:00", pause: 0,  farbe: "#446F0D" },
  GD:  { name: "Geteilter Dienst",    kurz: "GD",  start: "07:00", ende: "11:00", pause: 0, form: "geteilt", farbe: "#126369",
         zweiterAbschnitt: { start: "16:00", ende: "20:00" } },
  BD:  { name: "Bereitschaftsdienst", kurz: "BD",  start: "08:00", ende: "20:00", pause: 0,  bereitschaft: true, farbe: "#6D28D9" },
  RB:  { name: "Rufbereitschaft",     kurz: "RB",  start: "16:30", ende: "08:00", pause: 0,  form: "ruf", rufbereitschaft: true, farbe: "#475569" },
});

function rechtlich({
  ueber8 = false,
  ueber10 = false,
  bereitschaft = false,
  sonnFei = false,
  nacht = false,
  pausePruefen = false,
  extras = [],
} = {}) {
  const quellen = ["§ 5 ArbZG", "§ 87 Abs. 1 Nr. 2 BetrVG"];
  const check = ["Mitbestimmung des Betriebsrats bei Beginn, Ende und Verteilung der Arbeitszeit (§ 87 Abs. 1 Nr. 2 BetrVG) klären."];
  if (pausePruefen) {
    quellen.push("§ 4 ArbZG");
    check.push("Gesetzliche Ruhepausen nach § 4 ArbZG (> 6 h: 30 min, > 9 h: 45 min) in den Betriebs-Dienstarten hinterlegen.");
  }
  if (ueber8 || ueber10) {
    quellen.push("§ 3 ArbZG", "§ 7 ArbZG");
    check.push("Ausgleichszeitraum nach § 3 ArbZG (max. 8 h werktäglich im Schnitt von 24 Wochen bzw. 6 Monaten) sicherstellen.");
  }
  if (ueber10) {
    check.push("Dienste über 10 h erfordern eine tarifliche oder auf Tarifvertrag basierende Betriebs-/Dienstvereinbarung (§ 7 Abs. 1 Nr. 1 / Abs. 2a ArbZG).");
  }
  if (bereitschaft) {
    check.push("12h-/24h-Dienste mit Bereitschaft nur bei erheblichem Anteil von Arbeitsbereitschaft oder Bereitschaftsdienst zulässig.");
  }
  if (sonnFei) {
    quellen.push("§§ 9–13 ArbZG", "§ 11 Abs. 3 ArbZG");
    check.push("Ausnahme/Bewilligung für Sonn- und Feiertagsarbeit (§§ 9–13 ArbZG) sowie Ersatzruhetage (§ 11 Abs. 3 ArbZG) prüfen.");
  }
  if (nacht) {
    quellen.push("§ 6 ArbZG");
    check.push("Arbeitswissenschaftliche Gestaltung der Nachtarbeit sowie arbeitsmedizinische Vorsorge (§ 6 Abs. 3 ArbZG) beachten.");
  }
  for (const e of extras) check.push(e);
  return {
    schichtlaengeUeber8h: ueber8,
    schichtlaengeUeber10h: ueber10,
    bereitschaftAnteilErforderlich: bereitschaft,
    sonnUndFeiertag: sonnFei,
    nachtarbeit: nacht,
    betriebsratHinweis: true,
    rechtsquellen: [...new Set(quellen)],
    pruefungVorUebernahme: check,
  };
}

/** 15 kuratierte Dienstmodelle (9 Bestandsmodelle + 6 Erweiterungen). */
export const DIENSTMODELL_BIBLIOTHEK = tief([
  {
    id: "zwei-woechentlich", name: "2-Schicht, wöchentlich wechselnd",
    kurz: "Früh und Spät im Wochenwechsel, Wochenende frei",
    beschreibung: "Der einfachste Fall: zwei Gruppen tauschen jede Woche zwischen Früh- und Spätdienst. Kein Nachtdienst, keine Wochenendarbeit.",
    branchen: ["produktion", "handel", "logistik", "gastronomie", "sonstiges", "reinigung"],
    gruppen: 2, versatzTage: 7, vollkonti: false, dienste: ["F", "S"],
    tage: ["F","F","F","F","F","-","-","S","S","S","S","S","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Betriebszeit etwa 06 bis 22 Uhr, Montag bis Freitag.",
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({}),
    typischeStaerken: ["Keine Nachtarbeit", "Freie Wochenenden", "Einfach kommunizierbar"],
    typischeRisiken: ["Wochenendarbeit nicht abgedeckt", "Wöchentlicher Wechsel belastet den Rhythmus leicht"],
  },
  {
    id: "drei-teilkonti", name: "3-Schicht teilkontinuierlich",
    kurz: "Rund um die Uhr, aber nur werktags",
    beschreibung: "Drei Gruppen decken Früh, Spät und Nacht von Montag bis Freitag ab. Am Wochenende steht der Betrieb.",
    branchen: ["produktion", "logistik", "sonstiges"],
    gruppen: 3, versatzTage: 7, vollkonti: false, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","F","-","-","S","S","S","S","S","-","-","N","N","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 5, besetzung: "1 Gruppe je Dienst" },
    passt: "Durchgehende Fertigung werktags, Wochenende ruht.",
    hinweis: "Fünf Nachtdienste am Stück gelten arbeitswissenschaftlich als belastend. Drei bis vier sind empfohlen.",
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ nacht: true }),
    typischeStaerken: ["24-Stunden-Werktagsabdeckung", "Freie Wochenenden"],
    typischeRisiken: ["Fünf Nächte am Stück", "Keine Wochenendabdeckung"],
  },
  {
    id: "vier-x-vier", name: "4x4 Vollkonti, klassisch",
    kurz: "Vier Gruppen, je vier Tage Früh, Spät, Nacht, frei",
    beschreibung: "Das verbreitetste Modell der Fertigungsindustrie. Vier Gruppen rotieren in Viererblöcken durch alle Dienste.",
    branchen: ["produktion", "logistik", "komplexe_wechselschicht", "leitstelle", "sonstiges"],
    gruppen: 4, versatzTage: 4, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","S","S","S","S","N","N","N","N","-","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 12, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "Anlagen, die nicht stillstehen dürfen.",
    hinweis: "Zwölf Diensttage am Stück. Das ist die bekannte Schwäche dieses Modells — die entzerrte Fassung behebt sie bei gleicher Wochenarbeitszeit.",
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ sonnFei: true, nacht: true, extras: ["12 Dienste am Stück arbeitswissenschaftlich kritisch prüfen."] }),
    typischeStaerken: ["Lückenlose 24/7-Deckung", "Hohe Planbarkeit"],
    typischeRisiken: ["12 Diensttage am Stück", "42 h/Woche erfordert ggf. Ausgleichstage"],
  },
  {
    id: "vier-x-vier-entzerrt", name: "4x4 Vollkonti, entzerrt",
    kurz: "Wie 4x4, aber mit Freitag nach jedem Block",
    beschreibung: "Gleiche Deckung und gleiche Wochenarbeitszeit wie das klassische 4x4, aber nach jedem Viererblock folgt ein freier Tag. Höchstens vier Dienste am Stück.",
    branchen: ["produktion", "logistik", "komplexe_wechselschicht", "leitstelle", "pflege", "ambulante_pflege", "klinik", "sicherheit", "werk_objektschutz", "sonstiges"],
    gruppen: 4, versatzTage: 4, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","-","S","S","S","S","-","N","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 4, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "Wie 4x4, wenn die Belastung durch lange Dienstserien vermieden werden soll.",
    empfohlen: true,
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ sonnFei: true, nacht: true }),
    typischeStaerken: ["Höchstens 4 Dienste am Stück", "Vorwärtsrotation F-S-N"],
    typischeRisiken: ["42 h/Woche (Ausgleich prüfen)", "Nur 1 Gruppe je Dienst ohne Springer"],
  },
  {
    id: "panama", name: "Panama, 2-2-3 mit 12-Stunden-Diensten",
    kurz: "Zwei an, zwei frei, drei an — jedes zweite Wochenende ganz frei",
    beschreibung: "Vier Gruppen, zwölfstündige Tag- und Nachtdienste. Zwei Gruppen sind täglich im Einsatz. Jede Gruppe hat jedes zweite Wochenende vollständig frei.",
    branchen: ["produktion", "sicherheit", "werk_objektschutz", "komplexe_wechselschicht", "leitstelle", "rettung", "sonstiges", "feuerwehr"],
    gruppen: 4, versatzTage: 7, vollkonti: true, dienste: ["T12", "N12"],
    tage: ["T12","T12","-","-","T12","T12","T12","-","-","T12","T12","-","-","-",
           "N12","N12","-","-","N12","N12","N12","-","-","N12","N12","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 3, nachtserie: 3, besetzung: "1 Gruppe je Dienst" },
    passt: "Wenn lange Freiblöcke wichtiger sind als kurze Dienste.",
    hinweis: "Zwölfstündige Dienste sind nach dem Arbeitszeitgesetz nur zulässig, wenn im Schnitt über sechs Monate acht Stunden je Werktag nicht überschritten werden oder erhebliche Bereitschaftsanteile vorliegen.",
    dauerKategorie: "12h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ ueber8: true, ueber10: true, bereitschaft: true, sonnFei: true, nacht: true, pausePruefen: true }),
    typischeStaerken: ["Jedes 2. Wochenende frei", "Max. 3 Dienste am Stück"],
    typischeRisiken: ["12h-Dienste erfordern § 7 ArbZG", "Hohe Tagesermüdung"],
  },
  {
    id: "fuenf-schicht", name: "5-Schicht Vollkonti, 9,75 Stunden",
    kurz: "Fünf Gruppen, keine Einzeldienste, viele freie Wochenenden",
    beschreibung: "Fünf Gruppen mit leicht verlängerten Diensten. Höchstens vier Dienste und vier Nächte am Stück, keine isolierten Diensttage.",
    branchen: ["sicherheit", "werk_objektschutz", "komplexe_wechselschicht", "behoerde", "leitstelle", "klinik", "rettung", "sonstiges", "feuerwehr"],
    gruppen: 5, versatzTage: 7, vollkonti: true, dienste: ["F9", "S9", "N9"],
    tage: ["-","N9","N9","N9","N9","-","-","-","S9","S9","S9","-","N9","N9",
           "N9","-","-","-","S9","S9","S9","S9","-","-","F9","F9","-","-",
           "F9","F9","F9","-","-","F9","F9"],
    kennzahlen: { wochenstunden: 40.95, serie: 4, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "41-Stunden-Woche im Vollkontibetrieb, etwa im öffentlichen Dienst.",
    empfohlen: true,
    dauerKategorie: "9-10h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ ueber8: true, sonnFei: true, nacht: true, pausePruefen: true }),
    typischeStaerken: ["40,95 h/Woche nahe 41 h", "Keine Einzeldienste", "Viele freie Wochenenden"],
    typischeRisiken: ["9,75 h erfordern Ausgleichszeitraum § 3 ArbZG", "5 Gruppen benötigen ausreichend Kopfzahl"],
  },
  {
    id: "stufe-8", name: "Stufenmodell F F S S N N frei frei",
    kurz: "Acht Gruppen im Tagesversatz, immer zwei je Dienst",
    beschreibung: "Jede Gruppe startet einen Tag später als die vorherige. Dadurch sind an jedem Tag genau zwei Gruppen je Dienstart im Einsatz — die Besetzung ist besonders gleichmäßig.",
    branchen: ["pflege", "klinik", "rettung", "leitstelle", "sonstiges", "feuerwehr"],
    gruppen: 8, versatzTage: 1, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","S","S","N","N","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 6, nachtserie: 2, besetzung: "2 Gruppen je Dienst" },
    passt: "Größere Stationen und Wachen mit mehr als 30 Personen.",
    empfohlen: true,
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ sonnFei: true, nacht: true }),
    typischeStaerken: ["Nur 2 Nächte am Stück", "Vorwärtsrotation", "Sehr gleichmäßige Besetzung"],
    typischeRisiken: ["6 Dienste am Stück", "Benötigt 8 stabile Gruppen"],
  },
  {
    id: "stufe-11", name: "Stufenmodell drei Tage je Dienst",
    kurz: "Elf Gruppen im Tagesversatz, immer drei je Dienst",
    beschreibung: "Wie das achtstufige Modell, aber mit drei Tagen je Dienstart und drei Gruppen gleichzeitig je Dienst.",
    branchen: ["klinik", "pflege", "leitstelle", "sonstiges"],
    gruppen: 11, versatzTage: 1, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","S","S","S","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 45.8, serie: 9, nachtserie: 3, besetzung: "3 Gruppen je Dienst" },
    passt: "Große Einheiten mit hohem Grundbedarf.",
    hinweis: "45,8 Wochenstunden liegen über jedem üblichen Vertrag. Ohne Teilzeitanteile oder zusätzliche Freischichten ist das Modell so nicht einsetzbar.",
    dauerKategorie: "8h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ sonnFei: true, nacht: true, extras: ["45,8 h/Woche erfordern verpflichtende Freischichten/Teilzeitsteuerung."] }),
    typischeStaerken: ["3 Gruppen parallel je Dienst"],
    typischeRisiken: ["45,8 h/Woche", "9 Dienste am Stück"],
  },
  {
    id: "24-72", name: "24-Stunden-Dienst mit 72 Stunden frei",
    kurz: "Ein voller Tag Dienst, drei Tage frei",
    beschreibung: "Vier Gruppen im Tagesversatz. Klassisch bei Feuerwehr und Rettungsdienst, wo erhebliche Teile Bereitschaft sind.",
    branchen: ["rettung", "sicherheit", "behoerde", "sonstiges", "feuerwehr"],
    gruppen: 4, versatzTage: 1, vollkonti: true, dienste: ["V24"],
    tage: ["V24","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 1, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Wachdienste mit hohem Bereitschaftsanteil.",
    hinweis: "24-Stunden-Dienste setzen eine Regelung nach § 7 Arbeitszeitgesetz voraus und sind nur bei erheblichem Bereitschaftsanteil zulässig.",
    dauerKategorie: "24h", arbeitsform: "fest",
    rechtlicheVoraussetzungen: rechtlich({ ueber8: true, ueber10: true, bereitschaft: true, sonnFei: true, nacht: true, pausePruefen: true }),
    typischeStaerken: ["72 h Erholung nach jedem Dienst", "Geringe Pendelbelastung"],
    typischeRisiken: ["Nur mit § 7 ArbZG + erheblichem Bereitschaftsanteil zulässig"],
  },
  {
    id: "tags-mo-fr", name: "1-Schicht Tagdienst (Mo–Fr)",
    kurz: "Standard-Tagdienst an Werktagen, Wochenende frei",
    beschreibung: "Eine Gruppe arbeitet werktags im Tagdienst; flexibel kombinierbar mit Gleitzeit oder Zwischendiensten.",
    branchen: ["handel", "produktion", "logistik", "pflege", "klinik", "sonstiges", "behoerde"],
    gruppen: 1, versatzTage: 0, vollkonti: false, dienste: ["Z"],
    tage: ["Z","Z","Z","Z","Z","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Verwaltung, Tagespflege, Werkstätten ohne Wochenendbetrieb.",
    dauerKategorie: "8h", arbeitsform: "flex",
    rechtlicheVoraussetzungen: rechtlich({}),
    typischeStaerken: ["Familienfreundlich", "Kein Nacht-/Sonntagsrisiko"],
    typischeRisiken: ["Nur Kernzeit 09–17 Uhr"],
  },
  {
    id: "zwei-schicht-sa", name: "2-Schicht mit Samstag (6-Tage-Mischmodell)",
    kurz: "Früh und Spät von Montag bis Samstag",
    beschreibung: "Zwei Gruppen im Mischwechsel decken Handel und Logistik inklusive Samstag ab.",
    branchen: ["handel", "logistik", "ambulante_pflege", "gastronomie", "reinigung", "sonstiges"],
    gruppen: 2, versatzTage: 7, vollkonti: false, dienste: ["F", "S"],
    tage: ["F","F","F","F","F","-","-","S","S","S","S","-","S","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Betriebszeit Mo–Sa ohne Nachtschicht.",
    dauerKategorie: "8h", arbeitsform: "misch",
    rechtlicheVoraussetzungen: rechtlich({}),
    typischeStaerken: ["Samstagsabdeckung", "Kein Nachtdienst"],
    typischeRisiken: ["Weniger freie Wochenenden"],
  },
  {
    id: "drei-schicht-vorwaerts-kurz", name: "3-Schicht Vollkonti kurz (2-2-2-4, 5 Gruppen)",
    kurz: "Zwei Früh, zwei Spät, zwei Nacht, vier frei",
    beschreibung: "Schnell vorwärts rotierendes Fünfgruppen-Modell mit kurzen Nachtblöcken und hoher Erholung.",
    branchen: ["produktion", "logistik", "komplexe_wechselschicht", "leitstelle", "klinik", "pflege", "sicherheit", "werk_objektschutz", "sonstiges"],
    gruppen: 5, versatzTage: 2, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","S","S","N","N","-","-","-","-"],
    kennzahlen: { wochenstunden: 33.6, serie: 6, nachtserie: 2, besetzung: "1 Gruppe je Dienst" },
    passt: "Gesundheitsschonende Vollkonti-Rotation mit Vollzeit-/Zusatzschichten.",
    dauerKategorie: "8h", arbeitsform: "flex",
    rechtlicheVoraussetzungen: rechtlich({ sonnFei: true, nacht: true }),
    typischeStaerken: ["Max. 2 Nächte am Stück", "4 Tage frei pro Zyklus"],
    typischeRisiken: ["33,6 h/Woche Grundlast erfordert Zusatzdienste für Vollzeit"],
  },
  {
    id: "vier-schicht-10h", name: "4-Schicht 10-Stunden-Tagdienst",
    kurz: "Vier 10-Stunden-Tage pro Block, vier Tage frei",
    beschreibung: "Verlängerte Tagdienste reduzieren Pendelwege und schaffen lange Freiblöcke.",
    branchen: ["logistik", "produktion", "sicherheit", "werk_objektschutz", "handel", "sonstiges"],
    gruppen: 4, versatzTage: 2, vollkonti: true, dienste: ["T10"],
    tage: ["T10","T10","T10","T10","-","-","-","-"],
    kennzahlen: { wochenstunden: 35, serie: 4, nachtserie: 0, besetzung: "2 Gruppen je Dienst" },
    passt: "Betriebe mit ausgedehnter Tagabdeckung ohne Nachtschicht.",
    dauerKategorie: "9-10h", arbeitsform: "misch",
    rechtlicheVoraussetzungen: rechtlich({ ueber8: true, sonnFei: true }),
    typischeStaerken: ["4 Tage frei pro Zyklus", "Kein Nachtdienst"],
    typischeRisiken: ["10 h erfordert Ausgleich nach § 3 ArbZG", "Keine Nachtabdeckung"],
  },
  {
    id: "geteilter-dienst-flex", name: "Geteilter Dienst (Mischmodell)",
    kurz: "Morgen- und Abendspitze in zwei Abschnitten",
    beschreibung: "Deckt Spitzenzeiten morgens und abends ab; lange Zwischenpause zählt nicht als Arbeitszeit.",
    branchen: ["pflege", "ambulante_pflege", "gastronomie", "reinigung", "sonstiges"],
    gruppen: 2, versatzTage: 7, vollkonti: false, dienste: ["GD", "Z"],
    tage: ["GD","GD","GD","GD","GD","-","-","Z","Z","Z","Z","Z","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Ambulante Pflege, Gastronomie und Servicespitzen.",
    dauerKategorie: "8h", arbeitsform: "misch",
    geteilterDienst: true,
    rechtlicheVoraussetzungen: rechtlich({ extras: ["Länge der Pause zwischen den Abschnitten auf Ruhezeit- und Belastungswirkung prüfen."] }),
    typischeStaerken: ["Passt exakt zu Morgen-/Abendspitzen"],
    typischeRisiken: ["Lange Anwesenheitsspanne (Pendel-/Freizeitbelastung)"],
  },
  {
    id: "bereitschaft-rufbereitschaft", name: "Bereitschaft & Rufbereitschaft (Flex-Rotation)",
    kurz: "Regeldienst kombiniert mit Bereitschafts- und Rufbereitschaftstagen",
    beschreibung: "Vier Gruppen wechseln zwischen Tagdienst, Bereitschaftsdienst und Rufbereitschaft für durchgehende Erreichbarkeit.",
    branchen: ["klinik", "pflege", "ambulante_pflege", "rettung", "sicherheit", "werk_objektschutz", "komplexe_wechselschicht", "sonstiges"],
    gruppen: 4, versatzTage: 1, vollkonti: true, dienste: ["Z", "BD", "RB"],
    tage: ["Z","BD","RB","-"],
    kennzahlen: { wochenstunden: 35, serie: 2, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Technische Störungsdienste, Kliniken und mobile Bereitschaft.",
    dauerKategorie: "individuell", arbeitsform: "flex",
    bereitschaft: true,
    rufbereitschaft: true,
    rechtlicheVoraussetzungen: rechtlich({ ueber8: true, ueber10: true, bereitschaft: true, sonnFei: true, nacht: true, pausePruefen: true, extras: ["Inanspruchnahme in Rufbereitschaft verkürzt die Ruhezeit sofort — getrennt erfassen."] }),
    typischeStaerken: ["24/7-Erreichbarkeit mit geringerer Personalbindung"],
    typischeRisiken: ["Arbeitszeit ≠ Vergütung (Bereitschaftsfaktoren separat klären)"],
  },
]);

/** Alle Modelle für eine Branche (ohne "bestand"). */
export const modelleFuerBranche = (branche) => DIENSTMODELL_BIBLIOTHEK.filter((x) => x.branchen.includes(branche));

/** Einzelmodell anhand seiner ID; null bei unbekannter ID. */
export const modellById = (id) => DIENSTMODELL_BIBLIOTHEK.find((x) => x.id === id) || null;

/** Das aktuell hinterlegte Betriebsmodell als Referenzkandidat "bestand". */
export function bestandAlsModell(m) {
  const tage = Array.isArray(m && m.zyklus && m.zyklus.tage) ? m.zyklus.tage.map((t) => (!t || t === "-" ? "-" : t)) : ["-"];
  const dienste = [...new Set(tage.filter((t) => t !== "-"))];
  const einheiten = (Array.isArray(m && m.einheiten) ? m.einheiten : []).filter((e) => e && !e.pool);
  const arten = new Map((Array.isArray(m && m.dienstarten) ? m.dienstarten : []).map((d) => [d.id, d]));
  let maxDauer = 0;
  let nacht = false;
  let bereitschaft = false;
  let ruf = false;
  let geteilt = false;
  let pauseFehlt = false;
  for (const id of dienste) {
    const da = arten.get(id);
    if (!da) continue;
    if (!ohneZeiten(da)) {
      maxDauer = Math.max(maxDauer, dauer(da));
      if (da.form !== "ruf" && !da.rufbereitschaft && !pauseGenuegt(da) && pausePflicht(pausenAnwesenheit(da)) > 0) pauseFehlt = true;
    }
    if (typeof da.start === "string" && typeof da.ende === "string"
      && /^\d{2}:\d{2}/.test(da.start) && /^\d{2}:\d{2}/.test(da.ende)
      && (Number(da.start.slice(0, 2)) >= 20 || Number(da.start.slice(0, 2)) < 5 || Number(da.ende.slice(0, 2)) <= 6)) nacht = true;
    if (da.bereitschaft) bereitschaft = true;
    if (da.form === "ruf" || da.rufbereitschaft) ruf = true;
    if (da.form === "geteilt" || !!da.zweiterAbschnitt) geteilt = true;
  }
  const dauerKat = maxDauer > 16 ? "24h" : maxDauer > 10.5 ? "12h" : maxDauer > 8.5 ? "9-10h" : maxDauer > 0 ? "8h" : "individuell";
  return {
    id: "bestand",
    name: "Aktuelles Betriebsmodell (Bestand)",
    kurz: "Referenzvergleich gegen den bestehenden Zyklus",
    beschreibung: "Das derzeit hinterlegte Betriebsmodell als Vergleichsmaßstab.",
    branchen: [m && m.branche ? m.branche : "sonstiges"],
    gruppen: Math.max(1, einheiten.length),
    versatzTage: einheiten.length > 1 ? Math.max(1, Math.round(tage.length / einheiten.length)) : 0,
    vollkonti: tage.length > 0 && tage.some((t) => t !== "-"),
    dienste,
    tage,
    dauerKategorie: dauerKat,
    arbeitsform: geteilt ? "misch" : (bereitschaft || ruf ? "flex" : "fest"),
    istBestand: true,
    rechtlicheVoraussetzungen: rechtlich({
      ueber8: maxDauer > 8,
      ueber10: maxDauer > 10,
      bereitschaft: maxDauer > 10 && bereitschaft,
      sonnFei: tage.length >= 7,
      nacht,
      pausePruefen: pauseFehlt,
    }),
    typischeStaerken: ["Bereits im Betrieb eingeführt"],
    typischeRisiken: ["Referenzmodell — Abweichungen siehe Kennzahlen"],
  };
}

/**
 * Bildet Vorlagen-Dienstarten eines Modells auf Betriebs-Dienstarten ab (oder
 * auf die Zeitvorlagen der Bibliothek, falls keine Betriebs-Dienstart passt).
 * Fehlende Uhrzeiten werden ehrlich als nichtBewertbar ausgewiesen.
 */
export function modellAufBetriebAbbilden(modell, betriebDienstarten = [], manuell = null) {
  const arten = Array.isArray(betriebDienstarten) ? betriebDienstarten : [];
  const byId = new Map(arten.map((d) => [d.id, d]));
  const byKurz = new Map(arten.filter((d) => d && d.kurz && !d.posten).map((d) => [String(d.kurz).toUpperCase(), d]));
  const mapping = {};
  const zeiten = {};
  const fehlend = [];
  const dienste = Array.isArray(modell && modell.dienste) ? modell.dienste : [];
  for (const key of dienste) {
    const zielId = manuell && typeof manuell[key] === "string" ? manuell[key] : null;
    const gefunden = (zielId && byId.get(zielId)) || byId.get(key) || byKurz.get(String(key).toUpperCase()) || DIENST_VORLAGEN_BIBLIOTHEK[key] || null;
    if (!gefunden || (!gefunden.form && ohneZeiten(gefunden))) {
      fehlend.push(key);
      continue;
    }
    mapping[key] = gefunden.id || key;
    zeiten[key] = { ...gefunden, id: gefunden.id || key };
  }
  const bekanntIds = new Set(arten.filter((d) => d && d.id !== undefined && d.id !== null).map((d) => String(d.id)));
  const tageKeys = Array.isArray(modell && modell.tage)
    ? modell.tage.filter((t) => typeof t === "string" && t !== "-")
    : [];
  const pruefKeys = [...new Set([...dienste, ...tageKeys])];
  const betriebsFehlend = pruefKeys.filter((key) => {
    const ziel = mapping[key] || key;
    return !bekanntIds.has(String(ziel));
  });
  return {
    mapping,
    zeiten,
    fehlend,
    vollstaendig: fehlend.length === 0,
    betriebsFehlend,
    aufBetriebAbbildbar: betriebsFehlend.length === 0,
  };
}
