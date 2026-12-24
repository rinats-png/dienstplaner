/* ==========================================================================
   PAKETLISTE — die EINE Quelle der Branchenpakete (WP-I12b, Frage 1 aus docs/acc45/wp-i12-fragen.md)

   Die Liste (PAKETE) und die Frage „ist dieses Merkmal gebucht und nutzbar?“ (kannMerkmal) standen im
   Client (src/stufen.js, src/paketlogik.js); das Docker-Bild enthält src/ nicht. Hier stehen beide, ohne
   Abhängigkeit zur Oberfläche: der Rechenkern (server/lib/engine/befunde.mjs) wertet die Fachkraftquote
   damit serverseitig aus; src/stufen.js und src/paketlogik.js reichen dieselben Objekte nur weiter.
   Inhalte, Preise und Merkmale sind gegenüber der Fassung in src/stufen.js unverändert.
   ========================================================================== */
import { BRANCHENMODULE } from "./branchenmodule.mjs";
import { preisversion, AKTUELLE_PREISVERSION } from "./preise.mjs";
import { PAKET_MERKMALE, PAKET_FREIGABEN, kanonischesPaket, merkmalNutzbar, merkmaleInVorbereitung, paketNutzbar, paketZustand, paketBuchbar } from "./paketstand.mjs";

/* Paketpreise aus der Preisquelle (server/lib/preise.mjs, aktuelle Version; Betreiberentscheidung 03.12.2026 P-4).
   Ein Vertrag rechnet mit seiner eigenen Version (paketlogik.js mandantPaketkosten); `aufpreis` hier ist der Angebotspreis. */
const PREIS = preisversion(AKTUELLE_PREISVERSION).pakete;

export const PAKETE_ROH = [
  /* „sperreGesetz" steht bewusst im Kern und nicht in einem Zusatzpaket.

     Das gesetzliche Minimum ist kein Mehrwert, den man verkauft — es ist die
     Voraussetzung dafür, dass eine Dienstplanung ihren Zweck erfüllt. Eine
     Anwendung, die erkennt, dass jemand ohne die nach § 4 PflBG vorbehaltene
     Qualifikation eingeteilt ist, und schweigt, weil der Betrieb die kleinere
     Stufe gebucht hat, wäre nach einem Vorfall nicht zu verteidigen.

     Seit E-19 sperrt CENTRIC nicht mehr, es warnt — gesetzliche und eigene
     Vorgaben in jeder Stufe (E-21). Die Merkmale „sperreEigen" und „geofence"
     sind seit Nr. 13 (04.12.2026) kein Inhalt des Pakets Sicherheit mehr
     (server/lib/paketstand.mjs); ihre Namen bleiben in MERKMAL_NAMEN lesbar. */
  { id: "kern", name: "Kernplattform", pflicht: true,
    beschreibung: "Schichtplanung, Anträge, Zeiten, Stundenkonten, Auswertungen. "
      + "Gesetzliche und eigene Vorgaben warnen in jeder Stufe, mit Bestätigungsprotokoll.",
    merkmale: PAKET_MERKMALE.kern },
  /* Nr. 13 (04.12.2026): `verfuegbar` nennt nur, was an das Paket gebunden ist. Die Standortprüfung beim Stempeln
     (geofence) hat jeder Betrieb, eigene Vorgaben (sperreEigen) warnen in jeder Stufe, branchentypische Vorlagen für
     interne Vorgaben gibt es nicht — nichts davon ist Paketinhalt (Merkmale und Text; pruefungen/paket-beschreibung-umfang.test.js). */
  { id: "sicherheit", name: "Sicherheitsdienst", aufpreis: PREIS.sicherheit,
    verfuegbar: "",
    merkmale: PAKET_MERKMALE.sicherheit },
  { id: "pflege", name: "Pflege und Rettungsdienst", aufpreis: PREIS.pflege,
    verfuegbar: "Übergabeprotokoll.",
    merkmale: PAKET_MERKMALE.pflege },
  /* W54 (P-4): Klinik enthält das Paket Pflege — ohne Doppelberechnung (preise.mjs paketEnthaelt). */
  { id: "klinik", name: "Klinik", aufpreis: PREIS.klinik,
    verfuegbar: "Enthält das Paket Pflege ohne Doppelberechnung. Übergabeprotokoll.",
    merkmale: PAKET_MERKMALE.klinik },
  { id: "industrie", name: "Industrie, Technik und Anlagen", aufpreis: PREIS.industrie,
    verfuegbar: "",
    merkmale: PAKET_MERKMALE.industrie },
  { id: "ambulante_pflege", name: "Ambulante Pflege", aufpreis: PREIS.ambulante_pflege,
    verfuegbar: "Übergabeprotokoll.",
    merkmale: PAKET_MERKMALE.ambulante_pflege },
  { id: "logistik", name: "Logistik", aufpreis: PREIS.logistik,
    verfuegbar: "",
    merkmale: PAKET_MERKMALE.logistik },
  { id: "werk_objektschutz", name: "Werk- & Objektschutz", aufpreis: PREIS.werk_objektschutz,
    verfuegbar: "",
    merkmale: PAKET_MERKMALE.werk_objektschutz },
  { id: "komplexe_wechselschicht", name: "Komplexe Wechselschicht", aufpreis: PREIS.komplexe_wechselschicht,
    verfuegbar: "",
    merkmale: PAKET_MERKMALE.komplexe_wechselschicht },
];

/* Was ein Paket bewirbt, folgt dem Stand der Branchenmodule (Entscheidung G9,
   WP-19.0): Ein Modul, das noch „geplant" ist (nicht einschaltbar,
   server/lib/branchenmodule.mjs), steht nicht unter dem, was das Paket kann,
   sondern ausdrücklich „In Vorbereitung". Die Kennzeichnung kommt aus dem
   Registry-Status — keine zweite Liste, die driftet. `verfuegbar` ist der
   Text für das heute Nutzbare. Preise und Merkmale bleiben unverändert; über
   Zahlung und Buchbarkeit entscheidet diese Datei nicht. */
/* W20: Registry-Stand und Betreiberfreigaben sind einspritzbar (Vorgabe: die echten), damit Zustand 4 und 5 ohne Änderung von
   PAKET_FREIGABEN geprüft werden — Zustand, Buchbarkeit und Beschreibung kommen dann aus demselben Stand. */
export function mitModulstand(p, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) {
  if (p.pflicht) return { ...p, inVorbereitung: [], nutzbar: true, buchbar: true, zustand: 5 };
  const geplant = inVorbereitungModule(p, liste);
  return { ...p, inVorbereitung: geplant.map((x) => x.id), nutzbar: paketNutzbar(p.id, liste),
    zustand: paketZustand(p.id, liste, freigaben), buchbar: paketBuchbar(p.id, liste, freigaben), beschreibung: paketBeschreibung(p, liste) };
}

/* E-6 E6-2: Die Beschreibung nennt genau den Umfang, den es gibt — `verfuegbar` (Merkmale außerhalb der Registry) und die
   Registry-Module mit ihrem Stand: „vorläufig“ = technisch fertig, im Testbetrieb freischaltbar, fachliche Abnahme offen;
   „freigegeben“ = freigegeben; „geplant“ = in Vorbereitung. */
export function paketBeschreibung(p, liste = BRANCHENMODULE) {
  const geplant = new Set(inVorbereitungModule(p, liste).map((x) => x.id));
  const module = liste.filter((x) => p.merkmale.includes(x.merkmal) && x.pakete.includes(p.id));
  const namen = (f) => module.filter(f).map((x) => x.name).join(", ");
  const teile = [p.verfuegbar];
  const vorl = namen((x) => !geplant.has(x.id) && x.status !== "freigegeben");
  const frei = namen((x) => !geplant.has(x.id) && x.status === "freigegeben");
  if (frei) teile.push(`Module: ${frei}.`);
  if (vorl) teile.push(`Module, technisch fertig und im Testbetrieb freischaltbar (fachliche Abnahme offen): ${vorl}.`);
  if (geplant.size) teile.push(`In Vorbereitung: ${namen((x) => geplant.has(x.id))}.`);
  return teile.filter(Boolean).join(" ");
}

/** Die Registry-Module eines Pakets, die noch nicht nutzbar sind (Entscheidung G9). */
export function inVorbereitungModule(p, liste = BRANCHENMODULE) {
  const offen = new Set(merkmaleInVorbereitung(p.id, liste));
  return liste.filter((x) => offen.has(x.merkmal) && p.merkmale.includes(x.merkmal));
}

export const PAKETE = PAKETE_ROH.map((p) => mitModulstand(p));

export const paketVon = (id) => {
  const kanonisch = kanonischesPaket(id);
  return PAKETE.find((p) => p.id === kanonisch) || PAKETE[0];
};

/** Die gebuchten Pakete — nur eine echte Liste zählt (Review N3: keine Zeichenkette, kein Objekt).
 *  Alias-IDs (z. B. pflegeeinrichtungen → pflege, krankenhaus → klinik) werden kanonisch aufgelöst. */
const gebucht = (m) => (m && Array.isArray(m.pakete) ? m.pakete.map((id) => kanonischesPaket(id)) : []);

/**
 * Ist ein Merkmal für diesen Betrieb freigeschaltet? Das Paket muss gebucht sein UND das
 * Merkmal nutzbar (nicht in der Registry oder Modul abgenommen). Ein geplantes Merkmal ist nie
 * freigeschaltet, auch nicht bei gebuchtem Paket.
 */
export function kannMerkmal(m, merkmal, liste = BRANCHENMODULE) {
  const aktiv = ["kern", ...gebucht(m)];
  return merkmalNutzbar(merkmal, liste)
    && PAKETE.filter((p) => aktiv.includes(p.id)).some((p) => p.merkmale.includes(merkmal));
}
