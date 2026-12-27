/* ==========================================================================
   AVR DIAKONIE DEUTSCHLAND (AVR.DD) & REGIONALE ARK-VARIANTEN — QUELLENREGISTER
   Stand der Primärquellenprüfung: 2026-12-27

   Strikte epistemische Disziplin:
     - Jeder Zahlenwert stammt wörtlich aus einer am 2026-12-27 abgerufenen
       öffentlichen amtlichen Primärquelle (PDF/Kirchenrecht-Portal).
     - Keine erfundenen Werte, keine umgangenen Zugänge/Logins, keine
       ungeprüften Sekundär-Zusammenfassungen.
     - Nicht öffentlich abrufbare, 404-fehlerhafte, verlagsgeschützte oder
       in den geprüften Dokumenten nicht enthaltene Regelungen stehen strikt
       auf `wert: null` und sind in `avrOffeneDokumente()` mit vollständigen
       6-Feld-Dokumentmetadaten ausgewiesen.
     - Alle Exporte sind tief gefroren und rein funktional (keine Seiteneffekte,
       kein Netzwerk-/Dateizugriff).

   Hinweis: Diese Datei ergänzt die bestehenden Grundgerüste getrennt von
   `server/lib/branchenregelwerke.mjs` und `server/lib/tarifvorlagen.mjs`
   (keine stillschweigende Überschreibung produktiver Mandantenwerte).
   ========================================================================== */

export const AVR_QUELLEN_STAND = "2026-12-27";

export const EPISTEMISCHE_STATUS = Object.freeze([
  "primaerquelle_verifiziert",
  "primaerquelle_teilweise",
  "offen",
]);

const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

/** Rekursiv tief einfrieren; Zyklusschutz über WeakSet. */
function tiefFrieren(wert, gesehen = new WeakSet()) {
  if (wert === null || typeof wert !== "object") return wert;
  if (gesehen.has(wert)) return wert;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const eintrag of wert) tiefFrieren(eintrag, gesehen);
  } else {
    for (const schluessel of Object.keys(wert)) tiefFrieren(wert[schluessel], gesehen);
  }
  return Object.freeze(wert);
}

/** Prüft strenges Kalenderdatum JJJJ-MM-TT inkl. Schaltjahr-/Monatsgrenzen. */
function istDatumGueltig(str) {
  if (typeof str !== "string" || !DATUM_RE.test(str)) return false;
  const [j, m, t] = str.split("-").map(Number);
  if (m < 1 || m > 12 || t < 1 || t > 31) return false;
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
}

/** Prüft, ob ein gültiger Stichtag innerhalb [ab, bis] (beide inklusiv, null = offen) liegt. */
function liegtImZeitraum(stichtag, gueltigAb, gueltigBis) {
  if (gueltigAb !== null && stichtag < gueltigAb) return false;
  if (gueltigBis !== null && stichtag > gueltigBis) return false;
  return true;
}

/**
 * Erstellt eine einheitliche Quellenangabe.
 * @param {{ url: string|null, herausgeber: string, dokument: string, fundstelle: string|null, fassungStand: string|null, gueltigAb: string|null, gueltigBis: string|null, epistemischerStatus: "primaerquelle_verifiziert"|"primaerquelle_teilweise"|"offen", abgerufenAm?: string|null }} p
 */
function quelle(p) {
  return {
    url: p.url,
    herausgeber: p.herausgeber,
    dokument: p.dokument,
    fundstelle: p.fundstelle,
    fassungStand: p.fassungStand,
    gueltigAb: p.gueltigAb,
    gueltigBis: p.gueltigBis,
    epistemischerStatus: p.epistemischerStatus,
    abgerufenAm: p.abgerufenAm === undefined ? AVR_QUELLEN_STAND : p.abgerufenAm,
  };
}

/** Offener Wert (`wert: null`) mit Grund und Quellenverweis. */
function offenerWert(einheit, grund, quellenObj = null) {
  return {
    wert: null,
    einheit,
    epistemischerStatus: "offen",
    gueltigAb: null,
    gueltigBis: null,
    hinweis: grund,
    quelle: quellenObj,
  };
}

/** Verifizierter Einzelwert (ggf. mit Zeitraum). */
function wertEintrag(wert, einheit, quellenObj, extra = {}) {
  return {
    wert,
    einheit,
    epistemischerStatus: quellenObj.epistemischerStatus,
    gueltigAb: extra.gueltigAb !== undefined ? extra.gueltigAb : quellenObj.gueltigAb,
    gueltigBis: extra.gueltigBis !== undefined ? extra.gueltigBis : quellenObj.gueltigBis,
    ...(extra.hinweis ? { hinweis: extra.hinweis } : {}),
    quelle: quellenObj,
  };
}

/**
 * Wählt zu einem Stichtag die geltende Stufe aus einer zeitlich gestaffelten Liste.
 * Fail-closed: Liegt kein passender Abschnitt vor, wird `wert: null` mit Status `offen` geliefert.
 */
function stichtagAuswahl(perioden, stichtag, einheit, ausserhalbHinweis) {
  for (const p of perioden) {
    if (liegtImZeitraum(stichtag, p.gueltigAb, p.gueltigBis)) {
      return {
        wert: p.wert,
        einheit,
        epistemischerStatus: p.wert === null ? "offen" : p.quelle.epistemischerStatus,
        gueltigAb: p.gueltigAb,
        gueltigBis: p.gueltigBis,
        ...(p.hinweis ? { hinweis: p.hinweis } : {}),
        quelle: p.quelle,
      };
    }
  }
  return {
    wert: null,
    einheit,
    epistemischerStatus: "offen",
    gueltigAb: null,
    gueltigBis: null,
    hinweis: ausserhalbHinweis,
    quelle: null,
  };
}

/* ==========================================================================
   ZENTRALE PRIMÄRQUELLEN
   ========================================================================== */

const Q_AVRDD_202609 = quelle({
  url: "https://www.arkdd.de/avr/avrdd_20260901.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "AVR.DD — Arbeitsvertragsrichtlinien für Einrichtungen, die der Diakonie Deutschland angeschlossen sind",
  fundstelle: "Konsolidierte PDF-Ausgabe (240 S.)",
  fassungStand: "2026-09-01",
  gueltigAb: "2026-09-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKDD_RS_20250711 = quelle({
  url: "https://www.diakonie-rwl.de/sites/default/files/2025-07/Rundschreiben_Gesch%C3%A4ftsstelle_ARK.DD_07_11_2025.pdf",
  herausgeber: "Geschäftsstelle der Arbeitsrechtlichen Kommission der Diakonie Deutschland (ARK.DD), bereitgestellt über Diakonie RWL",
  dokument: "ARK.DD-Rundschreiben vom 11.07.2025 — Beschluss vom 09.07.2025 (Entgeltentwicklung 2026/2027)",
  fundstelle: "S. 1–13 (Ziff. I–IX, Tabellenanhang Anlagen 2, 5, 7a, 9, 10a, 10/III)",
  fassungStand: "2025-07-11",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_AVRDD_ARZT_HINWEIS = quelle({
  url: "https://www.arkdd.de/avr/avrdd_20260901.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "AVR.DD Anlage 8a — Regelungen für Ärztinnen und Ärzte",
  fundstelle: "S. 145–172 (Entgelttabelle Bereitschaftsdienst § 11 Abs. 2 ab 01.01.2025)",
  fassungStand: "2026-09-01 (Anlage 8a-Tabellenstand 2025-01-01)",
  gueltigAb: "2025-01-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_MVG_EKD = quelle({
  url: "https://kirchenrecht-ekd.de/document/55612",
  herausgeber: "Evangelische Kirche in Deutschland (EKD) — Fachinformationssystem Kirchenrecht",
  dokument: "Mitarbeitendenvertretungsgesetz der EKD (MVG-EKD), Ordnungsnr. 4.12",
  fundstelle: "Bekanntmachung der Neufassung vom 20.01.2024 (ABl. EKD S. 1), zuletzt geändert 12.12.2025 (ABl. EKD S. 169)",
  fassungStand: "2025-12-12",
  gueltigAb: "2024-01-20",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_AVR_DWBO = quelle({
  url: "https://www.diakonie-portal.de/diadwbo-uploads/user_upload/UEber_uns/Arbeitsrecht/AK/AVR/AVR_DWBO_Stand_2026-09-07.pdf",
  herausgeber: "Arbeitsrechtliche Kommission des Diakonischen Werkes Berlin-Brandenburg-schlesische Oberlausitz (AK DWBO)",
  dokument: "AVR der Diakonie Deutschland in der Fassung der Beschlüsse der AK DWBO",
  fundstelle: "Konsolidierte PDF-Ausgabe (293 S.), einschl. RS 06/2026 vom 07.09.2026",
  fassungStand: "2026-09-07",
  gueltigAb: "2026-07-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BATKF_EKVW = quelle({
  url: "https://www.kirchenrecht-ekvw.de/document/6105",
  herausgeber: "Evangelische Kirche von Westfalen (EKvW) — Fachinformationssystem Kirchenrecht",
  dokument: "Bundes-Angestellten-Tarifvertrag in kirchlicher Fassung (BAT-KF), Ordnungsnr. 1100",
  fundstelle: "Konsolidierte Online-Fassung inkl. ARR bis 25.03.2026 (KABl. 2026 I Nr. 25 S. 50)",
  fassungStand: "2026-03-25",
  gueltigAb: "2026-03-25",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BATKF_RS9_2025 = quelle({
  url: "https://www.diakonie-rwl.de/sites/default/files/2025-05/2025-05-28%20RS%209.pdf",
  herausgeber: "Diakonisches Werk Rheinland-Westfalen-Lippe e. V. (Diakonie RWL) / ARK-RWL",
  dokument: "Rundschreiben Nr. 9/2025 — Tarifeinigung der ARK-RWL zum BAT-KF vom 28.05.2025",
  fundstelle: "S. 1–7 (veröffentlicht im KABl. 2025 I Nr. 44 S. 70)",
  fassungStand: "2025-05-28",
  gueltigAb: "2025-04-01",
  gueltigBis: "2027-03-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BADEN_AR_AVR = quelle({
  url: "https://www.kirchenrecht-baden.de/document/4083",
  herausgeber: "Evangelische Landeskirche in Baden — Fachinformationssystem Kirchenrecht",
  dokument: "Arbeitsrechtsregelung über die Anwendung der AVR der Diakonie Deutschland (AR-AVR), Ordnungsnr. 921.200",
  fundstelle: "Vom 05.02.2003 (GVBl. S. 64), zuletzt geändert am 30.07.2025 (GVBl. Nr. 117 S. 266)",
  fassungStand: "2025-07-30",
  gueltigAb: "2025-07-30",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_6 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-ii-arbeitszeit/%C2%A7-6-regelmaessige-arbeitszeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 6 Regelmäßige Arbeitszeit",
  fundstelle: "Online-Textausgabe § 6 Abs. 1, 1a",
  fassungStand: null,
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_8 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-ii-arbeitszeit/%C2%A7-8-ausgleich-fuer-sonderformen-der-arbeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 8 Ausgleich für Sonderformen der Arbeit",
  fundstelle: "Online-Textausgabe § 8 Abs. 1–3",
  fassungStand: null,
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_ARKDH_ANLAGE9 = quelle({
  url: "https://www.ark-dh.de/system/files/dateien/anlage_9_0.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH)",
  dokument: "Anlage 9 AVR.KW — Tabelle der Zeitzuschläge (§ 20a Abs. 1 Satz 2) und des Überstundenentgelts",
  fundstelle: "PDF S. 3 (39-Stunden-Woche, Last-Modified 2026-10-05)",
  fassungStand: "2026-01-01",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-06-30",
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_VKDN_KTD_AETV31 = quelle({
  url: "https://vkdn-nordkirche.de/assets/content/doc/newsletter/Newsletter_4_2025.pdf",
  herausgeber: "Verband kirchlicher und diakonischer Dienstgeber in der Ev.-Luth. Kirche in Norddeutschland e. V. (VKDN)",
  dokument: "VKDN Newsletter 4-2025 — Änderungstarifvertrag Nr. 31 zum KTD vom 15.07.2025",
  fundstelle: "S. 1–6 (Laufzeit 24 Monate bis 31.12.2027)",
  fassungStand: "2025-09-02",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_TVDN_11 = quelle({
  url: "https://www.ddniedersachsen.de/assets/contract/tv-dn-i.d.f.-des--11.-anderungstarifvertrags.pdf",
  herausgeber: "Diakonischer Dienstgeberverband Niedersachsen e. V. (DDN)",
  dokument: "Tarifvertrag Diakonie Niedersachsen (TV DN) i. d. F. des 11. Änderungstarifvertrags vom 22.11.2023",
  fundstelle: "Konsolidierte PDF-Ausgabe (74 S.), §§ 8–18",
  fassungStand: "2024-04-01",
  gueltigAb: "2024-04-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_AVRKW_EKHN = quelle({
  url: "https://www.kirchenrecht-ekhn.de/document/40072",
  herausgeber: "Diakonie in Kurhessen-Waldeck / EKKW — Fachinformationssystem Kirchenrecht (EKHN)",
  dokument: "AVR.KW — Arbeitsvertragsrichtlinien für Einrichtungen, die dem Diakonischen Werk in Kurhessen-Waldeck angeschlossen sind (DH 2.1.1)",
  fundstelle: "§§ 9, 9a, 9e, 9f, 9h, 20, 20a, 20b, 28a, 28b AVR.KW (ABl. EKKW 2026 S. 162 Nr. 115)",
  fassungStand: "2026-09-21",
  gueltigAb: "2026-01-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_AVRKW_ANLAGE8 = quelle({
  url: "https://www.kirchenrecht-ekhn.de/document/56856",
  herausgeber: "Diakonie in Kurhessen-Waldeck / EKKW — Fachinformationssystem Kirchenrecht (EKHN)",
  dokument: "Anlage 8 AVR.KW — Bereitschaftsdienst und Rufbereitschaft (DH 2.1.2.8)",
  fundstelle: "Teil A (2), (3), (6), (9)–(10), Teil B (7)–(9) (ABl. EKKW 2025 S. 333 Nr. 205)",
  fassungStand: "2025-11-17",
  gueltigAb: "2025-11-17",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_AVRHN_EKHN = quelle({
  url: "https://www.kirchenrecht-ekhn.de/document/40276",
  herausgeber: "Diakonie in Hessen und Nassau / EKHN — Fachinformationssystem Kirchenrecht",
  dokument: "AVR.HN — Arbeitsvertragsrichtlinien der Diakonie in Hessen und Nassau (DH 2.2.1)",
  fundstelle: "Vom 07.11.2013 (ABl. EKHN 2014 S. 38), zuletzt geändert am 21.09.2026 (ABl. EKHN 2026 Ausgabe 10)",
  fassungStand: "2026-09-21",
  gueltigAb: "2026-09-21",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_AVRDD_20260101 = quelle({
  url: "https://www.arkdd.de/avr/avrdd_20260101.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "AVR.DD — Gesamtfassung Stand 01.01.2026 (Anlage 8a Ärztinnen und Ärzte, S. 144–171)",
  fundstelle: "Anlage 8a §§ 8–11 (S. 150–157)",
  fassungStand: "2026-01-01",
  gueltigAb: "2025-01-01",
  gueltigBis: "2026-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKDD_RS_20261125 = quelle({
  url: "https://www.arkdd.de/rs/rs_20261125.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "ARK.DD-Rundschreiben vom 25.11.2026 — Schlichtungsspruch vom 17.11.2026 (Anlage 8a AVR.DD)",
  fundstelle: "S. 1–3 (Ziff. A.I.1–A.I.3)",
  fassungStand: "2026-11-25",
  gueltigAb: "2026-04-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKDD_RS_20261130 = quelle({
  url: "https://www.arkdd.de/rs/rs_20261130.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "ARK.DD-Rundschreiben vom 30.11.2026 — Tabellenanhang zum Schlichtungsspruch vom 17.11.2026 (Anlage 8a AVR.DD)",
  fundstelle: "S. 1–2 (Anhang 1 zu § 17 Abs. 1 Satz 1, § 3 Abs. 2 Satz 2, § 11 Abs. 2 Satz 1)",
  fassungStand: "2026-11-30",
  gueltigAb: "2026-04-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_MD_PRESSE_20250630 = quelle({
  url: "https://www.diakonie-mitteldeutschland.de/2025-kommission-beschliesst-steigerung-der-verguetung/",
  herausgeber: "Diakonie Mitteldeutschland",
  dokument: "Pressemitteilung — Kommission beschließt Steigerung der Vergütung (2026/2027)",
  fundstelle: "Online-Mitteilung vom 30.06.2025",
  fassungStand: "2025-06-30",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_teilweise",
});

/* ==========================================================================
   MVG.EKD REFERENZ (MITBESTIMMUNG BEI ARBEITSZEIT & DIENSTPLÄNEN)
   ========================================================================== */

export const AVR_MVG_EKD_REFERENZ = tiefFrieren({
  ordnungsnummer: "4.12",
  kurzname: "MVG-EKD",
  quelle: Q_MVG_EKD,
  normen: [
    {
      paragraf: "§ 36a MVG-EKD",
      titel: "Einigungsstellen",
      bezug: "Entscheidung bei Nichteinigung in mitbestimmungspflichtigen Angelegenheiten (soweit vorgesehen).",
    },
    {
      paragraf: "§ 38 Abs. 1 MVG-EKD",
      titel: "Mitbestimmungsverfahren / Zustimmungsvorbehalt",
      bezug: "Eine mitbestimmungspflichtige Maßnahme darf erst nach Zustimmung der Mitarbeitendenvertretung, kirchengerichtlicher Ersetzung oder Einigungsstellen-Spruch vollzogen werden; ohne Beteiligung ist sie unwirksam.",
    },
    {
      paragraf: "§ 40 Buchst. d MVG-EKD",
      titel: "Mitbestimmung in organisatorischen und sozialen Angelegenheiten — Arbeitszeit & Dienstpläne",
      bezug: "Mitbestimmungsrecht bei Beginn und Ende der täglichen Arbeitszeit und der Pausen, Verteilung der Arbeitszeit auf die einzelnen Wochentage sowie Festlegung der Grundsätze für die Aufstellung von Dienstplänen.",
    },
  ],
  hinweis: "Für nicht-EKD- bzw. landeskirchliche Träger gilt ergänzend bzw. abweichend das jeweilige regionale Mitarbeitervertretungsrecht.",
});

/* ==========================================================================
   ANLAGEN-KATALOG DER AVR.DD (AUS INHALTSVERZEICHNIS avrdd_20260901.pdf, S. 5–6)
   ========================================================================== */

export const AVR_DD_ANLAGEN_KATALOG = tiefFrieren([
  { anlage: "Anlage 1", titel: "Eingruppierungskatalog (EG 1–13)", seite: 108 },
  { anlage: "Anlage 2", titel: "Entgelttabelle (gültig ab 01.09.2026)", seite: 130 },
  { anlage: "Anlage 5", titel: "Sonderentgelte 110 v. H. (EG 1–4, gültig ab 01.09.2026)", seite: 131 },
  { anlage: "Anlage 6", titel: "Vitaltag (gültig 01.01.2026 bis 31.12.2027)", seite: 132 },
  { anlage: "Anlage 7", titel: "Einigungsstelle", seite: 134 },
  { anlage: "Anlage 7a", titel: "Zuschlagsberechtigte Arbeiten (1,95 € ab 01.09.2026 lt. RS 11.07.2025)", seite: 136 },
  { anlage: "Anlage 8", titel: "Bereitschaftsdienst und Rufbereitschaft (Abschnitte A, B, C)", seite: 138 },
  { anlage: "Anlage 8a", titel: "Regelungen für Ärztinnen und Ärzte", seite: 145 },
  { anlage: "Anlage 9", titel: "Tabelle der Zeitzuschläge (§ 20a Abs. 1 S. 2) und des Überstundenentgelts (Anlage 8)", seite: 173 },
  { anlage: "Anlage 10/I–V & 10a", titel: "Ausbildungsverhältnisse und Ausbildungsentgelte", seite: 174 },
  { anlage: "Anlage 11", titel: "Erprobung Demografie und Innovation", seite: 215 },
  { anlage: "Anlage 12", titel: "Vermögenswirksame Leistungen", seite: 216 },
  { anlage: "Anlage 14", titel: "Jahressonderzahlung", seite: 220 },
  { anlage: "Anlage 16", titel: "Besondere Entgeltregelungen (Anlage 16)", seite: 224 },
  { anlage: "Anlage 17", titel: "Dienstvereinbarung aufgrund einer vorübergehenden wirtschaftlichen Notlage", seite: 227 },
  { anlage: "SicherungsO", titel: "Sicherungsordnung", seite: 231 },
]);

/* ==========================================================================
   TABELLEN (WÖRTLICH AUS DEN OFFIZIELLEN PDFs ABGESCHRIEBEN)
   ========================================================================== */

/** AVR.DD Anlage 9 — gültig ab 2026-09-01 (avrdd_20260901.pdf S. 173 & RS 11.07.2025 S. 10). */
const AVRDD_ANLAGE9_20260901 = [
  { eg: 1, stundenentgelt: 15.34, ueberstundenZuschlag: 4.60, ueberstundenEntgeltAnlage8: 19.94, sonntagOderFeiertag: 5.37, feiertagAmSonntag: 7.67, nacht: 3.84, samstag: 2.30 },
  { eg: 2, stundenentgelt: 16.84, ueberstundenZuschlag: 5.05, ueberstundenEntgeltAnlage8: 21.90, sonntagOderFeiertag: 5.89, feiertagAmSonntag: 8.42, nacht: 4.21, samstag: 2.53 },
  { eg: 3, stundenentgelt: 18.68, ueberstundenZuschlag: 5.60, ueberstundenEntgeltAnlage8: 24.28, sonntagOderFeiertag: 6.54, feiertagAmSonntag: 9.34, nacht: 4.67, samstag: 2.80 },
  { eg: 4, stundenentgelt: 19.95, ueberstundenZuschlag: 4.99, ueberstundenEntgeltAnlage8: 24.94, sonntagOderFeiertag: 6.98, feiertagAmSonntag: 9.97, nacht: 4.99, samstag: 2.99 },
  { eg: 5, stundenentgelt: 21.55, ueberstundenZuschlag: 5.39, ueberstundenEntgeltAnlage8: 26.93, sonntagOderFeiertag: 7.54, feiertagAmSonntag: 10.77, nacht: 5.39, samstag: 3.23 },
  { eg: 6, stundenentgelt: 22.29, ueberstundenZuschlag: 5.57, ueberstundenEntgeltAnlage8: 27.87, sonntagOderFeiertag: 7.80, feiertagAmSonntag: 11.15, nacht: 5.57, samstag: 3.34 },
  { eg: 7, stundenentgelt: 24.90, ueberstundenZuschlag: 6.22, ueberstundenEntgeltAnlage8: 31.12, sonntagOderFeiertag: 8.71, feiertagAmSonntag: 12.45, nacht: 6.22, samstag: 3.73 },
  { eg: 8, stundenentgelt: 27.34, ueberstundenZuschlag: 5.47, ueberstundenEntgeltAnlage8: 32.81, sonntagOderFeiertag: 9.57, feiertagAmSonntag: 13.67, nacht: 6.83, samstag: 4.10 },
  { eg: 9, stundenentgelt: 29.88, ueberstundenZuschlag: 4.48, ueberstundenEntgeltAnlage8: 34.36, sonntagOderFeiertag: 10.46, feiertagAmSonntag: 14.94, nacht: 7.47, samstag: 4.48 },
  { eg: 10, stundenentgelt: 33.96, ueberstundenZuschlag: 5.09, ueberstundenEntgeltAnlage8: 39.05, sonntagOderFeiertag: 11.88, feiertagAmSonntag: 16.98, nacht: 8.49, samstag: 5.09 },
  { eg: 11, stundenentgelt: 38.56, ueberstundenZuschlag: 5.78, ueberstundenEntgeltAnlage8: 44.34, sonntagOderFeiertag: 13.50, feiertagAmSonntag: 19.28, nacht: 9.64, samstag: 5.78 },
  { eg: 12, stundenentgelt: 40.63, ueberstundenZuschlag: 6.09, ueberstundenEntgeltAnlage8: 46.72, sonntagOderFeiertag: 14.22, feiertagAmSonntag: 20.31, nacht: 10.16, samstag: 6.09 },
  { eg: 13, stundenentgelt: 45.91, ueberstundenZuschlag: 6.89, ueberstundenEntgeltAnlage8: 52.80, sonntagOderFeiertag: 16.07, feiertagAmSonntag: 22.96, nacht: 11.48, samstag: 6.89 },
];

/** AVR.KW Anlage 9 — gültig ab 2026-01-01 bis mind. 2027-06-30 (ark-dh.de anlage_9_0.pdf S. 3). */
const AVRKW_ANLAGE9_20260101 = [
  { eg: 1, stundenentgelt: 14.46, ueberstundenZuschlag: 4.34, ueberstundenEntgelt: 18.80, sonntag: 4.34, feiertagAmSonntagOhneFa: 21.69, feiertagAmSonntagMitFa: 7.23, feiertagOhneFa: 19.52, feiertagMitFa: 5.06, vorfestOsternPfingsten: 3.62, vorfestWeihnachtenNeujahr: 14.46 },
  { eg: 2, stundenentgelt: 15.95, ueberstundenZuschlag: 4.79, ueberstundenEntgelt: 20.74, sonntag: 4.79, feiertagAmSonntagOhneFa: 23.93, feiertagAmSonntagMitFa: 7.98, feiertagOhneFa: 21.53, feiertagMitFa: 5.58, vorfestOsternPfingsten: 3.99, vorfestWeihnachtenNeujahr: 15.95 },
  { eg: 3, stundenentgelt: 17.79, ueberstundenZuschlag: 5.34, ueberstundenEntgelt: 23.13, sonntag: 5.34, feiertagAmSonntagOhneFa: 26.69, feiertagAmSonntagMitFa: 8.90, feiertagOhneFa: 24.02, feiertagMitFa: 6.23, vorfestOsternPfingsten: 4.45, vorfestWeihnachtenNeujahr: 17.79 },
  { eg: 4, stundenentgelt: 19.06, ueberstundenZuschlag: 4.77, ueberstundenEntgelt: 23.83, sonntag: 4.77, feiertagAmSonntagOhneFa: 28.59, feiertagAmSonntagMitFa: 9.53, feiertagOhneFa: 25.73, feiertagMitFa: 6.67, vorfestOsternPfingsten: 4.77, vorfestWeihnachtenNeujahr: 19.06 },
  { eg: 5, stundenentgelt: 21.19, ueberstundenZuschlag: 5.30, ueberstundenEntgelt: 26.49, sonntag: 5.30, feiertagAmSonntagOhneFa: 31.79, feiertagAmSonntagMitFa: 10.60, feiertagOhneFa: 28.61, feiertagMitFa: 7.42, vorfestOsternPfingsten: 5.30, vorfestWeihnachtenNeujahr: 21.19 },
  { eg: 6, stundenentgelt: 21.95, ueberstundenZuschlag: 5.49, ueberstundenEntgelt: 27.44, sonntag: 5.49, feiertagAmSonntagOhneFa: 32.93, feiertagAmSonntagMitFa: 10.98, feiertagOhneFa: 29.63, feiertagMitFa: 7.68, vorfestOsternPfingsten: 5.49, vorfestWeihnachtenNeujahr: 21.95 },
  { eg: 7, stundenentgelt: 24.13, ueberstundenZuschlag: 6.03, ueberstundenEntgelt: 30.16, sonntag: 6.03, feiertagAmSonntagOhneFa: 36.20, feiertagAmSonntagMitFa: 12.07, feiertagOhneFa: 32.58, feiertagMitFa: 8.45, vorfestOsternPfingsten: 6.03, vorfestWeihnachtenNeujahr: 24.13 },
  { eg: 8, stundenentgelt: 26.42, ueberstundenZuschlag: 5.28, ueberstundenEntgelt: 31.70, sonntag: 6.61, feiertagAmSonntagOhneFa: 39.63, feiertagAmSonntagMitFa: 13.21, feiertagOhneFa: 35.67, feiertagMitFa: 9.25, vorfestOsternPfingsten: 6.61, vorfestWeihnachtenNeujahr: 26.42 },
  { eg: 9, stundenentgelt: 28.75, ueberstundenZuschlag: 4.31, ueberstundenEntgelt: 33.06, sonntag: 7.19, feiertagAmSonntagOhneFa: 43.13, feiertagAmSonntagMitFa: 14.38, feiertagOhneFa: 38.81, feiertagMitFa: 10.06, vorfestOsternPfingsten: 7.19, vorfestWeihnachtenNeujahr: 28.75 },
  { eg: 10, stundenentgelt: 32.49, ueberstundenZuschlag: 4.87, ueberstundenEntgelt: 37.36, sonntag: 8.12, feiertagAmSonntagOhneFa: 48.74, feiertagAmSonntagMitFa: 16.25, feiertagOhneFa: 43.86, feiertagMitFa: 11.37, vorfestOsternPfingsten: 8.12, vorfestWeihnachtenNeujahr: 32.49 },
  { eg: 11, stundenentgelt: 36.71, ueberstundenZuschlag: 5.51, ueberstundenEntgelt: 42.22, sonntag: 9.18, feiertagAmSonntagOhneFa: 55.07, feiertagAmSonntagMitFa: 18.36, feiertagOhneFa: 49.56, feiertagMitFa: 12.85, vorfestOsternPfingsten: 9.18, vorfestWeihnachtenNeujahr: 36.71 },
  { eg: 12, stundenentgelt: 38.60, ueberstundenZuschlag: 5.79, ueberstundenEntgelt: 44.39, sonntag: 9.65, feiertagAmSonntagOhneFa: 57.90, feiertagAmSonntagMitFa: 19.30, feiertagOhneFa: 52.11, feiertagMitFa: 13.51, vorfestOsternPfingsten: 9.65, vorfestWeihnachtenNeujahr: 38.60 },
  { eg: 13, stundenentgelt: 43.45, ueberstundenZuschlag: 6.52, ueberstundenEntgelt: 49.97, sonntag: 10.86, feiertagAmSonntagOhneFa: 65.18, feiertagAmSonntagMitFa: 21.73, feiertagOhneFa: 58.66, feiertagMitFa: 15.21, vorfestOsternPfingsten: 10.86, vorfestWeihnachtenNeujahr: 43.45 },
];

/* ==========================================================================
   OFFENE / NICHT ÖFFENTLICHE / 404-DOKUMENTE (EXAKT 6-FELD-METADATEN + null)
   ========================================================================== */

const OFFENE_DOKUMENTE = tiefFrieren([
  {
    // 6-Feld-Dokumentmetadaten:
    dokument: "AVR-Bayern Onlineversion (vollständige konsolidierte Fassung inkl. § 39 & Anlagen)",
    herausgeber: "Diakonisches Werk Bayern / Arbeitsrechtliche Kommission Bayern (ARK Bayern)",
    url: "https://www.diakonie-bayern.de/fileadmin/Bilder_Dateien/Mitarbeiten/AVR_Bayern_Onlineversion_03.11.2026.pdf",
    fassungStand: "2026-11-03 (über URL referenziert, jedoch HTTP 404)",
    gueltigAb: null,
    gueltigBis: null,
    // Klassifizierung:
    region: "avr-bayern",
    epistemischerStatus: "offen",
    zugang: "http_404",
    wert: null,
    hinweis: "Direktlink lieferte am 2026-12-27 HTTP 404; Archivseite https://ark-bayern.de/beschluesse-avr-bayern-divo/ enthielt keinen direkten konsolidierten PDF-Abruf. Keine Werte aus Such-Snippets übernommen.",
  },
  {
    dokument: "AVR Diakonie Mitteldeutschland (konsolidierte PDF-Broschüre inkl. §§ 9–9j, 20, 20a, Anlage 8 & 9)",
    herausgeber: "Diakonie Mitteldeutschland / Arbeitsrechtliche Kommission (Verlagsrechte: Hüthig Jehle Rehm GmbH)",
    url: "https://www.diakonie-mitteldeutschland.de/2025-kommission-beschliesst-steigerung-der-verguetung/",
    fassungStand: null,
    gueltigAb: "2026-01-01",
    gueltigBis: "2027-12-31",
    region: "avr-mitteldeutschland",
    epistemischerStatus: "offen",
    zugang: "verlagsurheberrecht",
    wert: null,
    hinweis: "Öffentlich direkt verifiziert ist ausschließlich die Pressemitteilung vom 30.06.2025 (+3,0 % mind. 100 € ab 01.01.2026, +2,8 % ab 01.01.2027). Konsolidierter AVR-Text unterliegt Verlagsurheberrecht und ist nicht frei verlinkt.",
  },
  {
    dokument: "AVR.HN (Hessen und Nassau) — Entgelttabellen / gesonderte Anlagen 2026/2027",
    herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH) / EKHN",
    url: "https://www.kirchenrecht-ekhn.de/document/40276",
    fassungStand: "2026-09-21",
    gueltigAb: null,
    gueltigBis: null,
    region: "avr-hn-hessen",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Konsolidierter Haupttext AVR.HN §§ 13–48 (document/40276, Stand 21.09.2026, ABl. EKHN 2026 Ausgabe 10) ist vollständig verifiziert; gesonderte Entgelttabellen/Entgeltrunden 2026/2027 wurden in diesem Lauf nicht separat extrahiert.",
  },
  {
    dokument: "AVR.DD Anlage 9 — Tabellenstand vor dem 01.09.2026 (01.03.2025 bis 31.08.2026)",
    herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
    url: "https://www.arkdd.de/avr/avrdd_20250301.pdf",
    fassungStand: "2025-03-01",
    gueltigAb: "2025-03-01",
    gueltigBis: "2026-08-31",
    region: "avr-dd-bund",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "PDF existiert öffentlich (HTTP 200), wurde in diesem Lauf nicht im Detail eingelesen; für Stichtage vor 2026-09-01 werden keine Euro-Tabellenwerte zurückgerechnet.",
  },
  {
    dokument: "AVR DWBO — Anlage 8 (Bereitschaftsdienst/Rufbereitschaft) & Anlage 9 (Euro-Tabellen 2026/2027)",
    herausgeber: "Arbeitsrechtliche Kommission des Diakonischen Werkes Berlin-Brandenburg-schlesische Oberlausitz (AK DWBO)",
    url: "https://www.diakonie-portal.de/diadwbo-uploads/user_upload/UEber_uns/Arbeitsrecht/AK/AVR/AVR_DWBO_Stand_2026-09-07.pdf",
    fassungStand: "2026-09-07",
    gueltigAb: "2026-07-01",
    gueltigBis: null,
    region: "avr-dwbo",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Haupttext §§ 9, 9a, 9e, 20, 20a, 28a sowie Entgeltbeschluss 2026 sind vollständig verifiziert; Anlagen 8 und 9 wurden nicht seitenweise extrahiert und bleiben bis zur Auslesung null.",
  },
  {
    dokument: "BAT-KF — Anlage 5 (Bereitschaftsdienstentgelt) & Anlage 6 (TV-Ärzte-KF, Neufassung 2027)",
    herausgeber: "Arbeitsrechtliche Kommission Rheinland-Westfalen-Lippe (ARK-RWL) / EKvW",
    url: "https://www.kirchenrecht-ekvw.de/document/6105",
    fassungStand: "2026-03-25",
    gueltigAb: null,
    gueltigBis: null,
    region: "bat-kf-rwl",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "§§ 6, 7, 8, 25 BAT-KF inkl. 2027-Urlaubsregelung sind verifiziert; Anlagen 5 und 6 (inkl. ggf. 2027-TV-Ärzte-KF-Neuregelung) wurden nicht direkt verifiziert und bleiben null.",
  },
  {
    dokument: "AR-AVR Baden — Ergänzungstabelle zu § 15 / Anlage 2 sowie Detailabgleich §§ 9a, 20, 28b, Anlage 8",
    herausgeber: "Evangelische Landeskirche in Baden / Diakonisches Werk Baden",
    url: "https://www.kirchenrecht-baden.de/erlaeuterung/59116.pdf",
    fassungStand: null,
    gueltigAb: "2026-03-01",
    gueltigBis: null,
    region: "avr-baden",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Rahmentext 921.200 (Stand 30.07.2025) ist für § 9 Abs. 1 und § 20a Buchst. d verifiziert; die verlinkte Ergänzungstabelle 59116.pdf sowie weitere Detailabweichungen bleiben bis zur Vollprüfung null.",
  },
  {
    dokument: "AVR-Württemberg (Erstes Buch) — konsolidierte Fassung 2026/2027 inkl. § 7 Abs. 5, Schichtzulagen, Urlaub & Bereitschaftsdienst",
    herausgeber: "Diakonisches Werk Württemberg / Arbeitsrechtliche Kommission Württemberg",
    url: "https://www.xn--avr-wrttemberg-ksb.de/",
    fassungStand: null,
    gueltigAb: null,
    gueltigBis: null,
    region: "avr-wuerttemberg",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Online-Textausgabe ohne ausgewiesenes Gesamtstand-Datum; nur §§ 6 Abs. 1 und 8 Abs. 1–3 wurden direkt ausgelesen. Nachtfenster, Schichtzulagen, Urlaubstage und Bereitschaftsdienst bleiben null.",
  },
  {
    dokument: "KTD (Kirchlicher Tarifvertrag Diakonie) — konsolidierter Manteltext (Wochenarbeitszeit, Ruhezeit, Überstunden, Feiertag, Samstag, Urlaub & Vorwerte vor 01.04.2027)",
    herausgeber: "Verband kirchlicher und diakonischer Dienstgeber in der Ev.-Luth. Kirche in Norddeutschland e. V. (VKDN)",
    url: "https://vkdn-nordkirche.de/tarifvertraege/",
    fassungStand: null,
    gueltigAb: null,
    gueltigBis: null,
    region: "ktd-nord",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Verifiziert sind die Änderungen durch ÄTV Nr. 31 vom 15.07.2025 (VKDN Newsletter 4-2025); der vollständige konsolidierte KTD-Manteltext sowie Vorwerte vor dem 01.04.2027 bleiben null.",
  },
  {
    dokument: "TV DN (Tarifvertrag Diakonie Niedersachsen) — etwaige 12./13. Änderungstarifverträge 2025/2026/2027",
    herausgeber: "Diakonischer Dienstgeberverband Niedersachsen e. V. (DDN)",
    url: "https://www.ddniedersachsen.de/assets/contract/tv-dn-i.d.f.-des--11.-anderungstarifvertrags.pdf",
    fassungStand: "2024-04-01 (11. ÄTV vom 22.11.2023)",
    gueltigAb: "2024-04-01",
    gueltigBis: null,
    region: "tv-dn-niedersachsen",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    wert: null,
    hinweis: "Öffentlich direkt abrufbar war am 2026-12-27 der Stand des 11. ÄTV (ab 01.04.2024). Etwaige Folgetarifverträge für 2025–2027 sind noch nicht verifiziert.",
  },
]);

/* ==========================================================================
   DOKUMENTIERTE ABWEICHUNGEN ZUM BESTEHENDEN ENTWURF `avr-dd-bundesrahmen-2026`
   IN `server/lib/tarifvorlagen.mjs` (NUR BERICHT, KEINE DIREKTE ÄNDERUNG)
   ========================================================================== */

export const AVR_TARIFVORLAGE_ABWEICHUNGEN = tiefFrieren([
  {
    feld: "zuschlagssaetze[id=samstag].bedingung",
    entwurfInTarifvorlagen: "„nicht bei regulärer Schicht- oder Wechselschichtarbeit“",
    primaerquelleAvrdd20260901: "§ 20a Abs. 1 Satz 2 Buchst. f AVR.DD (S. 58) lautet wörtlich: „für Arbeit an Samstagen in der Zeit von 13.00 bis 21.00 Uhr 15 v. H.“ — ohne Schicht-/Wechselschicht-Ausschluss.",
  },
  {
    feld: "zuschlagssaetze[id=feiertag-werktag].bedingung",
    entwurfInTarifvorlagen: "„werktags; für 24.12. & 31.12. besteht nach § 20a kein genereller eigener Zeitzuschlag“",
    primaerquelleAvrdd20260901: "Richtig für AVR.DD Bundesrahmen (§ 20a Buchst. d ist gestrichen). Wichtig: Regionale Werke (z. B. AVR DWBO, BAT-KF, AVR-Wü, AVR.KW, AR-AVR Baden) sehen dagegen eigene Zuschläge für 24.12./31.12. vor!",
  },
  {
    feld: "zuschlagssaetze[id=bereitschaftsdienst-nacht]",
    entwurfInTarifvorlagen: "Quelle „Anlage 8“, bezugsbasis „unbekannt“, zeitraumVon/Bis null",
    primaerquelleAvrdd20260901: "§ 28b Abs. 6 AVR.DD (S. 83): Nicht-ärztliche Mitarbeitende in Krankenhäusern erhalten 15 v. H. des Überstundenentgelts gemäß Anlage 9 AVR für Bereitschaftsdienst von 21:00 bis 06:00 Uhr (nicht in Freizeit abgeltbar).",
  },
  {
    feld: "zuschlagssaetze[*].kumulativMitNacht",
    entwurfInTarifvorlagen: "null",
    primaerquelleAvrdd20260901: "§ 20a Abs. 2 Unterabs. 1 AVR.DD (S. 58): Nur b), c) und f) schließen sich gegenseitig aus (höchster Zuschlag). Nachtarbeit e) und Überstunden a) stehen nicht in dieser Ausschlussliste.",
  },
  {
    feld: "einstellungenVorlage (wochenstunden, urlaubsanspruch, ruhezeit, maxTagesstunden, ausgleichWochen)",
    entwurfInTarifvorlagen: "alle null",
    primaerquelleAvrdd20260901: "Verifiziert: 39 h/Woche (§ 9 Abs. 1), 31 Arbeitstage Urlaub (§ 28a Abs. 1), 11 h Ruhezeit (10 h/9 h mit Ausgleich § 9a Abs. 3–4), 8 h/10 h Tageshöchstzeit (§ 9 Abs. 3), 1 Kalenderjahr Ausgleich (§ 9 Abs. 1 Satz 3).",
  },
]);

/* ==========================================================================
   REGIONSBAUER (STICHTAGSBEZOGEN, REIN FUNKTIONAL, FAIL-CLOSED)
   ========================================================================== */

function baueAvrDdBund(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    {
      gueltigAb: "2026-09-01",
      gueltigBis: "2027-10-30",
      wert: { linearProzent: 3.0, hinweis: "Tabellenentgelte Anlagen 2 & 5 +3,0 % (Ausnahme EG 1: 2.501,19 € / 2.577,49 €); Schlichtungsverzicht vor 31.10.2027." },
      quelle: Q_ARKDD_RS_20250711,
    },
    {
      gueltigAb: "2027-10-31",
      gueltigBis: null,
      wert: { linearProzent: 3.0, hinweis: "Tabellenstand 01.09.2026 gilt fort bis zu einem Folgebeschluss; Schlichtungsverzicht endete am 30.10.2027 (Verhandlungen ab Mai 2027 geplant)." },
      quelle: Q_ARKDD_RS_20250711,
    },
  ], stichtag, "entgeltrunde", "Für Stichtage vor 2026-09-01 wurde der Vorgängerbeschluss (01.03.2025) hier nicht im Detail ausgelesen.");

  const wechselschicht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-08-31", wert: 150, quelle: Q_ARKDD_RS_20250711, hinweis: "Vorwert bis 31.08.2026 (gemäß Ziff. VI Nr. 1a RS 11.07.2025: 150 € wird durch 200 € ersetzt)." },
    { gueltigAb: "2026-09-01", gueltigBis: "2027-06-30", wert: 200, quelle: Q_AVRDD_202609, hinweis: "§ 20 Abs. 1 AVR.DD (Teilzeit anteilig)." },
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: 250, quelle: Q_AVRDD_202609, hinweis: "§ 20 Abs. 1 AVR.DD ab 01.07.2027 (RS 11.07.2025 Ziff. VI Nr. 2a; Teilzeit anteilig)." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const schicht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-08-31", wert: 60, quelle: Q_ARKDD_RS_20250711, hinweis: "Vorwert bis 31.08.2026 (gemäß Ziff. VI Nr. 1b RS 11.07.2025: 60 € wird durch 80 € ersetzt)." },
    { gueltigAb: "2026-09-01", gueltigBis: "2027-06-30", wert: 80, quelle: Q_AVRDD_202609, hinweis: "§ 20 Abs. 3 AVR.DD (ständige Schichtarbeit oder geteilter Dienst innerhalb ≥13 h)." },
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: 100, quelle: Q_AVRDD_202609, hinweis: "§ 20 Abs. 3 AVR.DD ab 01.07.2027 (RS 11.07.2025 Ziff. VI Nr. 2b)." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const vitaltag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-12-31", wert: 1, quelle: Q_AVRDD_202609, hinweis: "Anlage 6 AVR.DD: 1 zusätzlicher arbeitsfreier Tag ab 10 Jahren Beschäftigungszeit (§ 11a), unabhängig von Arbeitstagen/Woche; befristet bis 31.12.2027." },
  ], stichtag, "tage_je_jahr", "Anlage 6 (Vitaltag) ist ausdrücklich nur vom 01.01.2026 bis 31.12.2027 gültig.");

  const anlage9Tabelle = stichtagAuswahl([
    { gueltigAb: "2026-09-01", gueltigBis: null, wert: AVRDD_ANLAGE9_20260901, quelle: Q_AVRDD_202609, hinweis: "Anlage 9 AVR.DD ab 01.09.2026 (104 v. H. Basisstufe Anlage 2; alle 13 Entgeltgruppen)." },
  ], stichtag, "tabelle_eur_je_stunde", "Anlage-9-Euro-Tabelle vor 2026-09-01 nicht aus avrdd_20250301.pdf eingelesen (fail-closed null).");

  return {
    region: "avr-dd-bund",
    name: "AVR Diakonie Deutschland (AVR.DD) — Bundesrahmen",
    regelwerkTyp: "avr_dd",
    anwendungsbereich: "Direkt angeschlossene Einrichtungen sowie Bereiche ohne abweichende gliedkirchlich-diakonische Regelung (§ 1a AVR.DD); Sonderregelung Ost vorbehalten.",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_AVRDD_202609.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 1 Satz 1 (ausschl. Pausen); freiwilliger Vollzeitkorridor 39–42 h mit 15 % EG-13-Zuschlag je Zusatzstunde." }),
      tagesstundenDurchschnitt: wertEintrag(7.8, "stunden_je_tag", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 2 Satz 1." }),
      maxTagesstundenRegel: wertEintrag(8, "stunden_je_tag", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 3 Satz 1." }),
      maxTagesstundenVerlaengert: wertEintrag(10, "stunden_je_tag", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 3 Satz 2; >10 h per DV nur bei erheblicher Arbeitsbereitschaft bzw. bestimmten stationären Einrichtungen (max. 2×/Woche oder 4×/14 Tage, Ausgleich 8 Wochen)." }),
      ausgleichszeitraum: wertEintrag("1_kalenderjahr", "zeitraum", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 1 Satz 3 & Abs. 3 Satz 4." }),
      freieSonntageProMonatSoll: wertEintrag(2, "sonntage_je_monat", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 4 Satz 3 (Soll-Vorschrift)." }),
      ersatzruhetagFristWochen: wertEintrag(2, "wochen", Q_AVRDD_202609, { hinweis: "§ 9 Abs. 4 Satz 4 (Sonntag oder Wochenfeiertag)." }),
      arbeitszeitkontoMonatskorridorStd: wertEintrag(30, "stunden_plus_minus", Q_AVRDD_202609, { hinweis: "§ 9b Abs. 5: ±30 h/Monat; Übertrag bis +150 h / -50 h (§ 9b Abs. 6); >150 h Ausgleich in 4 Monaten (§ 9b Abs. 8)." }),
      ueberstundenSchwellePlusstunden: wertEintrag(30, "stunden_je_monat", Q_AVRDD_202609, { hinweis: "§ 9c Abs. 4: ab >30 Plusstunden/Monat (Teilzeit anteilig), sofern angeordnet oder genehmigt." }),
    },
    ruhezeitUndPausen: {
      pausenRegel: wertEintrag("gesetzlich_arbzg_4", "normverweis", Q_AVRDD_202609, { hinweis: "§ 9a Abs. 1 (mind. § 4 ArbZG, unbezahlt); Bildschirmpause § 9a Abs. 1a: 5–10 min nach 50 min bei >60 min Dauerarbeit; Kurzpausen per DV (§ 9a Abs. 2)." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_AVRDD_202609, { hinweis: "§ 9a Abs. 3 Satz 1." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(10, "stunden", Q_AVRDD_202609, { hinweis: "§ 9a Abs. 3 Satz 2: Kürzung um 1 h in Behandlung/Pflege/Betreuung bei Ausgleich binnen 4 Wochen auf ≥12 h." }),
      ruhezeitKuerzungDvMinStunden: wertEintrag(9, "stunden", Q_AVRDD_202609, { hinweis: "§ 9a Abs. 4: per DV bis zu 2 h Kürzung (Ausgleich binnen 8 Wochen, soll nur 1×/Woche bzw. 2×/14 Tage)." }),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_AVRDD_202609, { hinweis: "§ 9e Abs. 4 AVR.DD (Nachtarbeitnehmer nach § 9f Abs. 1: >2 h zwischen 23:00 und 06:00 Uhr)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVRDD_202609, { hinweis: "§ 9e Abs. 4 AVR.DD." }),
    },
    zuschlaege: {
      bezugsbasis: wertEintrag("anlage9_104pct_basisstufe_anlage2", "formel", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 3 Satz 2 AVR.DD: 104 v. H. der Basisstufe der jeweiligen EG gemäß Anlage 2." }),
      ueberstunden: wertEintrag(
        { "EG1-3": 30, "EG4-7": 25, EG8: 20, "EG9-13_EGA3": 15 },
        "prozent_staffel",
        Q_AVRDD_202609,
        { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. a AVR.DD." },
      ),
      nacht: wertEintrag(25, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. e i. V. m. § 9e Abs. 4 (21:00–06:00 Uhr)." }),
      sonntag: wertEintrag(35, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. b AVR.DD." }),
      feiertagWerktag: wertEintrag(35, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c aa AVR.DD (kein eigener Satz „135 % ohne Freizeitausgleich“ in § 20a)." }),
      feiertagAmSonntag: wertEintrag(50, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c bb AVR.DD." }),
      vorfesttage24Und31Dez: wertEintrag(null, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. d ist gestrichen (kein genereller Vorfesttagszuschlag im Bundesrahmen)." }),
      samstag: wertEintrag(15, "prozent", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. f AVR.DD: 13:00–21:00 Uhr (Wortlaut ohne Schicht-/Wechselschicht-Ausschluss)." }),
      konkurrenzregel: wertEintrag("hoechster_aus_b_c_f_nacht_und_ueberstunden_kumulativ", "regel", Q_AVRDD_202609, { hinweis: "§ 20a Abs. 2 Unterabs. 1: Bei Zusammentreffen von b) Sonntag, c) Feiertag, f) Samstag nur höchster Zuschlag." }),
      bereitschaftsdienstNachtKrankenhaus: wertEintrag(15, "prozent_ueberstundenentgelt_anlage9", Q_AVRDD_202609, { hinweis: "§ 28b Abs. 6 AVR.DD: Nicht-ärztliche Mitarbeitende in Krankenhäusern, 21:00–06:00 Uhr, nicht in Freizeit abgeltbar." }),
    },
    schichtzulagen: {
      wechselschichtMonat: wechselschicht,
      schichtMonat: schicht,
      vertretungszuschlaege: wertEintrag(
        { stufeI: 30, stufeII: 45, stufeIII: 60 },
        "eur_je_bereitschaft_bzw_dienst",
        Q_AVRDD_202609,
        { hinweis: "§ 20b AVR.DD: I = Bereitschaft ≤2 h (max. 3×/Monat), II = Abruf, III = freiwillige Übernahme ≤48 h vor Dienst an Frei-Tag." },
      ),
    },
    bereitschaftUndRufbereitschaft: {
      anlage: "Anlage 8 (Abschnitte A, B, C)",
      stufenAbschnittA: wertEintrag(
        [
          { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.15, hinweis: "Hochstufung nach B bei Ø >3× Inanspruchnahme 22:00–06:00 Uhr." },
          { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.25 },
          { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.40 },
          { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.55 },
        ],
        "faktor_staffel",
        Q_AVRDD_202609,
        { hinweis: "Anlage 8 Abschnitt A Abs. 3 a (Hebammen, MTA, Pflegedienst; Abschnitt C Rettungsdienst ohne Einsatzdeckel)." },
      ),
      monatsstaffelZuschlagAbschnittA: wertEintrag(
        [
          { vonDienst: 1, bisDienst: 8, zusatzFaktor: 0.25 },
          { vonDienst: 9, bisDienst: 12, zusatzFaktor: 0.35 },
          { vonDienst: 13, bisDienst: null, zusatzFaktor: 0.45 },
        ],
        "faktor_staffel",
        Q_AVRDD_202609,
        { hinweis: "Anlage 8 A Abs. 3 b." },
      ),
      abschnittBPauschalFaktor: wertEintrag(0.25, "faktor", Q_AVRDD_202609, { hinweis: "Anlage 8 B Abs. 4: pauschal 25 %, ab 9. BD/Monat +15 %." }),
      maxTagesdauerStunden: wertEintrag({ ohneDv: 16, mitDv: 24, optOutWocheDurchschnitt: 58 }, "stunden", Q_AVRDD_202609, { hinweis: "Anlage 8 A Abs. 2 / B Abs. 3 (Opt-out schriftl., Widerruf 6 Monate)." }),
      rufbereitschaftFaktor: wertEintrag(0.125, "faktor", Q_AVRDD_202609, { hinweis: "Anlage 8 A Abs. 8 / B Abs. 6: 12,5 % als Arbeitszeit; außerhalb Aufenthaltsort min. 3 h Garantie (kürzeste Inanspruchnahme); max. 12×/Monat bei reiner RB; Ruhezeitkürzung ≤50 % Ausgleich binnen 8 Wochen." }),
    },
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(31, "arbeitstage_je_jahr", Q_AVRDD_202609, { hinweis: "§ 28a Abs. 1 AVR.DD (seit Kalenderjahr 2023)." }),
      zusatzurlaubNachtStaffel: wertEintrag(
        [
          { abStunden: 110, tage: 1 },
          { abStunden: 220, tage: 2 },
          { abStunden: 330, tage: 3 },
          { abStunden: 440, tage: 4 },
          { abStunden: 550, tage: 5 },
        ],
        "tage_je_jahr",
        Q_AVRDD_202609,
        { hinweis: "§ 28b Abs. 1–5 (21:00–06:00 Uhr Vorjahr inkl. BD & RB-Einsatz/Wegezeit; +1 Tag ab 50. Lebensjahr; Deckel 4 bzw. 5 in Jugendhilfe/§ 67 SGB XII)." },
      ),
      vitaltag,
    },
    anlage9Tabelle,
    anlagen: AVR_DD_ANLAGEN_KATALOG,
    mvgEkd: AVR_MVG_EKD_REFERENZ,
    hinweise: [
      "Keine automatische Übernahme in Mandanten-Regelwerke; MAV-Beteiligung (§§ 38, 40 Buchst. d MVG-EKD) vor Aktivierung dokumentieren.",
      "Regionale Arbeitsrechtliche Kommissionen (DWBO, RWL, Baden, Württemberg, Hessen, Nord, Niedersachsen, Bayern, Mitteldeutschland) weichen teils erheblich ab.",
    ],
  };
}

const AVRDD_ANLAGE8A_MONATSENTGELTE_20260401 = [
  { eg: "I", stufen: [
    { stufe: 1, abJahr: 1, eurJeMonat: 5724.40 },
    { stufe: 2, abJahr: 2, eurJeMonat: 6048.91 },
    { stufe: 3, abJahr: 3, eurJeMonat: 6280.65 },
    { stufe: 4, abJahr: 4, eurJeMonat: 6682.36 },
    { stufe: 5, abJahr: 5, eurJeMonat: 7161.32 },
    { stufe: 6, abJahr: 6, eurJeMonat: 7358.33 },
  ] },
  { eg: "II", stufen: [
    { stufe: 1, abJahr: 1, eurJeMonat: 7555.31 },
    { stufe: 2, abJahr: 4, eurJeMonat: 8188.79 },
    { stufe: 3, abJahr: 7, eurJeMonat: 8745.03 },
    { stufe: 4, abJahr: 9, eurJeMonat: 9069.47 },
    { stufe: 5, abJahr: 11, eurJeMonat: 9386.18 },
    { stufe: 6, abJahr: 13, eurJeMonat: 9702.92 },
  ] },
  { eg: "III", stufen: [
    { stufe: 1, abJahr: 1, eurJeMonat: 9463.48 },
    { stufe: 2, abJahr: 4, eurJeMonat: 10019.65 },
    { stufe: 3, abJahr: 7, eurJeMonat: 10815.43 },
  ] },
  { eg: "IV", stufen: [
    { stufe: 1, abJahr: 1, eurJeMonat: 11132.08 },
    { stufe: 2, abJahr: 4, eurJeMonat: 11927.88 },
  ] },
];

const AVRDD_ANLAGE8A_BD_STUNDENENTGELTE_20260401 = [
  { eg: "I", stufen: [36.88, 36.88, 38.27, 38.27, 39.69, 39.69] },
  { eg: "II", stufen: [43.85, 43.85, 45.25, 45.25, 46.23, 46.23] },
  { eg: "III", stufen: [47.34, 47.34, 48.74] },
  { eg: "IV", stufen: [51.52, 51.52] },
];

function baueAvrDdBundAerzte(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    {
      gueltigAb: "2026-04-01",
      gueltigBis: "2026-12-31",
      wert: { linearProzent: 2.0, unveraenderlichBis: "2026-12-31", hinweis: "Schlichtungsspruch 17.11.2026 (Ziff. A.I.1): Tabellen-, BD- und Rettungsdienst-Einsatzentgelte +2,0 v.H. ab 01.04.2026, unveränderlich bis einschl. 31.12.2026." },
      quelle: Q_ARKDD_RS_20261125,
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: null,
      wert: { linearProzent: 2.0, unveraenderlichBis: "2026-12-31", hinweis: "Bindungsfrist endete am 31.12.2026; Tabellenstand 01.04.2026 gilt ohne ausgewiesenen Folgebeschluss fort. Strukturelle Änderungen (§ 9 Abs. 10–11, § 10 Abs. 1, 5, 6) greifen ab 01.01.2027." },
      quelle: Q_ARKDD_RS_20261125,
    },
  ], stichtag, "entgeltrunde", "Für Stichtage vor 2026-04-01 wurden nur die EG-Bandbreiten des Standes 01.01.2025 ausgewiesen (Einzelstufen nicht als vollständige Tabelle hinterlegt).");

  const maxBdProMonat = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 4, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 9 Abs. 10 Satz 1 (bis 31.12.2026): bis zu 4 Bereitschaftsdienste innerhalb eines Kalendermonats." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 5, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.2.b) → § 9 Abs. 10 Satz 1 ab 01.01.2027: max. 12 BD in 3 Kalendermonaten, pro Monat aber höchstens 5 BD." },
  ], stichtag, "dienste_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const maxBdProDreiMonate = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: null, quelle: Q_AVRDD_20260101, hinweis: "Bis 31.12.2026 gilt eine monatliche Obergrenze (4 BD/Monat), kein 3-Monats-Kontingent." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 12, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.2.b) → § 9 Abs. 10 Satz 1 ab 01.01.2027: bis zu 12 BD innerhalb von 3 Kalendermonaten (max. 5/Monat)." },
  ], stichtag, "dienste_je_3_monate", "Kein verifizierter Wert für den gewählten Stichtag.");

  const dienstplanFristSanktionProzent = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 17.5, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 9 Abs. 11 Satz 2 & 5 (bis 31.12.2026): 17,5 Prozentpunkte BD-Bewertung bzw. 17,5 % RB-Zuschlag." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 10, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.2.d)–e) → § 9 Abs. 11 Satz 2 & 5 ab 01.01.2027: 10 v.H. regelmäßige Arbeit einschl. Schicht-/Wechselschicht und/oder +10 Prozentpunkte BD bzw. +10 v.H. RB (auch bei kurzfristiger Änderung < 3 Tage)." },
  ], stichtag, "prozent", "Kein verifizierter Wert für den gewählten Stichtag.");

  const nacht = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 15, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 10 Abs. 1 Satz 2 Buchst. b) (bis 31.12.2026, 21:00–06:00 Uhr)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 20, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.3.c) → § 10 Abs. 1 Satz 2 Buchst. b) ab 01.01.2027 (21:00–06:00 Uhr)." },
  ], stichtag, "prozent", "Kein verifizierter Wert für den gewählten Stichtag.");

  const samstag = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 0.64, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 10 Abs. 1 Satz 3 (bis 31.12.2026, 13:00–21:00 Uhr, sofern keine Schicht-/Wechselschichtarbeit)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 20, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.3.d) → § 10 Abs. 1 Satz 3 ab 01.01.2027: 20 v.H. des Stundenanteils Tabellenentgelt Stufe 3 (bzw. bei § 15 c), d) höchste tarifliche Stufe), außerhalb Wechselschicht-/Schichtarbeit." },
  ], stichtag, stichtag >= "2027-01-01" ? "prozent" : "eur_je_stunde", "Kein verifizierter Wert für den gewählten Stichtag.");

  const wechselschichtMonat = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 105, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 10 Abs. 5 (bis 31.12.2026): ständig 105 €/Monat, nicht ständig 0,63 €/Std." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 315, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.3.a) → § 10 Abs. 5 Satz 1–2 ab 01.01.2027: ständig 315 €/Monat, nicht ständig 1,89 €/Std." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 40, quelle: Q_AVRDD_20260101, hinweis: "Anlage 8a § 10 Abs. 6 (bis 31.12.2026): ständig 40 €/Monat, nicht ständig 0,24 €/Std." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 120, quelle: Q_ARKDD_RS_20261125, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.3.b) → § 10 Abs. 6 Satz 1–2 ab 01.01.2027: ständig 120 €/Monat, nicht ständig 0,72 €/Std." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const einsatzzuschlagRettungsdienstEur = stichtagAuswahl([
    { gueltigAb: "2026-04-01", gueltigBis: null, wert: 33.95, quelle: Q_ARKDD_RS_20261130, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.1.b) → § 3 Abs. 2 Satz 2 (rs_20261130.pdf S. 2): +2,0 v.H. ab 01.04.2026, nicht zusatzversorgungspflichtig. Vorherbetrag vor 01.04.2026 im Extrakt nicht separat ausgelesen." },
  ], stichtag, "eur_je_einsatz", "Vorherbetrag vor 2026-04-01 nicht separat aus avrdd_20260101.pdf ausgelesen (fail-closed null).");

  const monatsentgeltTabelle = stichtagAuswahl([
    { gueltigAb: "2026-04-01", gueltigBis: null, wert: AVRDD_ANLAGE8A_MONATSENTGELTE_20260401, quelle: Q_ARKDD_RS_20261130, hinweis: "Anhang 1 zu § 17 Abs. 1 Satz 1 Anlage 8a AVR.DD (40 Wochenstunden), gültig ab 01.04.2026 (rs_20261130.pdf S. 2; unveränderlich bis einschl. 31.12.2026)." },
  ], stichtag, "tabelle_eur_je_monat", "Vollständige Monatsentgelt-Tabelle vor 2026-04-01 hier nicht hinterlegt (fail-closed null).");

  const bdStundenentgeltTabelle2026 = stichtagAuswahl([
    { gueltigAb: "2026-04-01", gueltigBis: null, wert: AVRDD_ANLAGE8A_BD_STUNDENENTGELTE_20260401, quelle: Q_ARKDD_RS_20261130, hinweis: "§ 11 Abs. 2 Satz 1 Anlage 8a AVR.DD, gültig ab 01.04.2026 (rs_20261130.pdf S. 2; unveränderlich bis einschl. 31.12.2026)." },
  ], stichtag, "tabelle_eur_je_stunde", "Vollständige BD-Einzelstufen vor 2026-04-01 hier nicht hinterlegt (fail-closed null).");

  return {
    region: "avr-dd-bund-aerzte",
    name: "AVR.DD Anlage 8a — Ärztinnen und Ärzte (Bundesrahmen)",
    regelwerkTyp: "avr_dd_anlage_8a",
    anwendungsbereich: "Ärztinnen/Ärzte und Zahnärztinnen/Zahnärzte an Krankenhäusern, Reha-Kliniken, SPZ u. a. (§ 1c AVR.DD); Chefärzte ausgenommen.",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_ARKDD_RS_20261130.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(40, "stunden_je_woche", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 6 Abs. 1 (freiwillig bis 42 h); Ausgleich 1 Jahr." }),
      maxSchichtStunden: wertEintrag(12, "stunden_je_schicht", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 6 Abs. 5 (max. 4× >10 h in Folge, 8× in 2 Wochen; 72 h Abstand nach BD)." }),
      optOutWocheDurchschnitt: wertEintrag(56, "stunden_je_woche", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 9 Abs. 5 (6 Monate Ausgleich)." }),
      maxBdProMonat,
      maxBdProDreiMonate,
      maxRbProMonat: wertEintrag(13, "dienste_je_monat", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 9 Abs. 8 (bei Kombination BD+RB: Punktesystem § 9 Abs. 13, 52 Punkte)." }),
      dienstplanFristMonate: wertEintrag(1, "monat", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 9 Abs. 11 (Sanktion bis 31.12.2026: 17,5 %-Punkte BD / 17,5 % RB; ab 01.01.2027: 10 %)." }),
      dienstplanFristSanktionProzent,
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert("stunden", "Sondervorschriften im Einzelfall aus Anlage 8a & ArbZG § 5 zu prüfen (nicht vollständig extrahiert)."),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_AVRDD_20260101, { hinweis: "Anlage 8a § 8 Abs. 3 (avrdd_20260101.pdf S. 150)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVRDD_20260101, { hinweis: "Anlage 8a § 8 Abs. 3 (avrdd_20260101.pdf S. 150)." }),
    },
    zuschlaege: {
      bezugsbasis: wertEintrag("stufe_3_tabellenentgelt", "formel", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 (bei § 15 c/d höchste Stufe)." }),
      ueberstunden: wertEintrag(15, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 Buchst. a." }),
      nacht,
      sonntag: wertEintrag(25, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 Buchst. c." }),
      feiertagOhneFa: wertEintrag(135, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 Buchst. d i (inkl. Oster-/Pfingstsonntag; Deckel gesamt 235 %)." }),
      feiertagMitFa: wertEintrag(35, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 Buchst. d ii." }),
      vorfesttage24Und31Dez: wertEintrag(35, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 1 Buchst. e (ab 06:00 Uhr)." }),
      samstag,
      einsatzzuschlagRettungsdienstEur,
      bereitschaftsdienstZuschlag: wertEintrag(15, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 11 Abs. 3 (nicht in Freizeit abgeltbar; +10 %-Punkte ab 5. BD/Monat)." }),
      bereitschaftsdienstFeiertag: wertEintrag(25, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 11 Abs. 4." }),
      bereitschaftsdienstNacht: wertEintrag(15, "prozent", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 11 Abs. 5 (nicht in Freizeit abgeltbar)." }),
    },
    schichtzulagen: {
      wechselschichtMonat,
      schichtMonat,
    },
    bereitschaftUndRufbereitschaft: {
      stufen: wertEintrag(
        [
          { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 25, faktor: 0.70 },
          { stufe: "II", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.85 },
          { stufe: "III", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 1.00 },
        ],
        "faktor_staffel",
        Q_AVRDD_ARZT_HINWEIS,
        { hinweis: "Anlage 8a § 11 Abs. 1." },
      ),
      rufbereitschaftPauschale: wertEintrag({ moBisFr: 2, saSoFt: 4, unter12hFaktor: 0.125 }, "stundenentgelte_je_tag", Q_AVRDD_ARZT_HINWEIS, { hinweis: "Anlage 8a § 10 Abs. 3 (+50 % Zuschlag für Inanspruchnahme 00:00–06:00 Uhr)." }),
      bdStundenentgeltTabelle2026,
    },
    monatsentgeltTabelle,
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert("arbeitstage_je_jahr", "Urlaubsparagraf der Anlage 8a wurde in diesem Lauf nicht direkt ausgelesen."),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrDwbo(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-07-01", gueltigBis: "2026-12-31", wert: { festbetragWest: 100, festbetragOst: 103.90, hinweis: "Entgeltbeschluss 2026 Nr. 1 (Basisstufe Anlage 2; Moratorium 01.01.2026–30.06.2028)." }, quelle: Q_AVR_DWBO },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { linearProzent: 2.0, hinweis: "Entgeltbeschluss 2026 Nr. 2 (Basisstufe, Anlage 9, dynamisierte Zulagen; Moratorium bis 30.06.2028)." }, quelle: Q_AVR_DWBO },
  ], stichtag, "entgeltrunde", "Für Stichtage vor 2026-07-01 siehe Entgeltbeschluss 2025 (+4,5 % ab 01.04.2025, +3,0 % ab 01.07.2025).");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: { west: 53.82, ost: 55.92 }, quelle: Q_AVR_DWBO, hinweis: "§ 20 Abs. 1 AVR DWBO (mind. 13 h Zeitspanne; keine Wechselschichtzulage in § 20)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { west: 54.90, ost: 57.04 }, quelle: Q_AVR_DWBO, hinweis: "§ 20 Abs. 1 Anmerkung AVR DWBO ab 01.01.2027." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const samstag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: null, quelle: Q_AVR_DWBO, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. f AVR DWBO ist bis 30.06.2027 gestrichen." },
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: 15, quelle: Q_AVR_DWBO, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. f AVR DWBO ab 01.07.2027 (RS 02/2026): Samstags 13:00–20:00 Uhr." },
  ], stichtag, "prozent", "Kein verifizierter Wert für den gewählten Stichtag.");

  const bezugsbasis = stichtagAuswahl([
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { "EG1-4": 105, "EG5-13": 107.5 }, quelle: Q_AVR_DWBO, hinweis: "§ 20a Abs. 3 Satz 2 AVR DWBO ab 01.01.2027 (% der Basisstufe Anlage 2)." },
  ], stichtag, "prozent_basisstufe", "Vor 2027-01-01 verweist § 20a Abs. 3 pauschal auf Anlage 9 (Tabellen nicht extrahiert).");

  const maxTagesstundenPflege12h = stichtagAuswahl([
    { gueltigAb: "2027-01-01", gueltigBis: "2029-12-31", wert: 12, quelle: Q_AVR_DWBO, hinweis: "§ 9 Abs. 3 ab 01.01.2027 (RS 02/2026): DV + Einwilligung Textform, max. 5 Tage in Folge, 3 Jahre befristet; keine Ruhezeitverkürzung an diesen Tagen." },
  ], stichtag, "stunden_je_tag", "Vor 2027-01-01 gilt die allgemeine 8/10-h-Regel (§ 9 Abs. 3).");

  return {
    region: "avr-dwbo",
    name: "AVR DWBO (Berlin-Brandenburg-schlesische Oberlausitz / EKBO)",
    regelwerkTyp: "avr_dwbo",
    anwendungsbereich: "Mitgliedseinrichtungen des Diakonischen Werkes Berlin-Brandenburg-schlesische Oberlausitz (West/Ost).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_AVR_DWBO.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag({ west: 38.5, ost: 40, aerzte: 40 }, "stunden_je_woche", Q_AVR_DWBO, { hinweis: "§ 9 Abs. 1 & Sonderregelung Ost (7,7 h/Tag West, 8 h/Tag Ost)." }),
      maxTagesstundenRegel: wertEintrag(8, "stunden_je_tag", Q_AVR_DWBO),
      maxTagesstundenVerlaengert: wertEintrag(10, "stunden_je_tag", Q_AVR_DWBO),
      maxTagesstundenPflegeDvOption: maxTagesstundenPflege12h,
      ausgleichszeitraum: wertEintrag("1_kalenderjahr", "zeitraum", Q_AVR_DWBO, { hinweis: "§ 9 Abs. 1 Satz 3." }),
      freieSonntageProMonatSoll: wertEintrag(2, "sonntage_je_monat", Q_AVR_DWBO, { hinweis: "§ 9 Abs. 4." }),
      arbeitszeitkontoMonatskorridorStd: wertEintrag(30, "stunden_plus_minus", Q_AVR_DWBO, { hinweis: "§ 9b Abs. 5–6 (Teilzeit anteilig; Übertrag +150 / -50 h)." }),
    },
    ruhezeitUndPausen: {
      pausenRegel: wertEintrag("gesetzlich_arbzg_4", "normverweis", Q_AVR_DWBO, { hinweis: "§ 9a Abs. 1." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_AVR_DWBO, { hinweis: "§ 9a Abs. 3 Satz 1." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(10, "stunden", Q_AVR_DWBO, { hinweis: "§ 9a Abs. 3 Satz 2 (Ausgleich binnen 4 Wochen auf ≥12 h)." }),
      ruhezeitKuerzungDvMinStunden: wertEintrag(9, "stunden", Q_AVR_DWBO, { hinweis: "§ 9a Abs. 4 (Ausgleich binnen 8 Wochen)." }),
    },
    nachtfenster: {
      von: wertEintrag("20:00", "uhrzeit", Q_AVR_DWBO, { hinweis: "§ 9e Abs. 4 AVR DWBO (abweichend von 21:00 Uhr in AVR.DD Bund!)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVR_DWBO),
    },
    zuschlaege: {
      bezugsbasis,
      ueberstunden: wertEintrag({ "EG1-3": 30, "EG4-7": 25, EG8: 20, "EG9-13_A1-A3": 15 }, "prozent_staffel", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. a." }),
      nacht: wertEintrag(30, "prozent", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. e (20:00–06:00 Uhr)." }),
      sonntag: wertEintrag({ "EG1-3": 40, "EG4-13_A1-A3": 35 }, "prozent_staffel", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. b." }),
      feiertagWerktagUndVorfest: wertEintrag(45, "prozent", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c aa: Wochenfeiertage, Ostersonntag, Pfingstsonntag, 24./31.12. ab 14:00 Uhr." }),
      feiertagAmSonntag: wertEintrag(60, "prozent", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c bb." }),
      samstag,
      konkurrenzregel: wertEintrag(
        stichtag >= "2027-07-01" ? "hoechster_aus_b_c_f" : "hoechster_aus_b_c",
        "regel",
        Q_AVR_DWBO,
        { hinweis: "§ 20a Abs. 2 (RS 02/2026 ergänzt f ab 01.07.2027)." },
      ),
    },
    schichtzulagen: {
      wechselschichtMonat: offenerWert("eur_je_monat", "§ 20 AVR DWBO regelt keine gesonderte Wechselschichtzulage."),
      schichtMonat,
    },
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "Anlage 8 AVR DWBO wurde in diesem Lauf nicht ausgelesen; siehe avrOffeneDokumente()."),
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(31, "arbeitstage_je_jahr", Q_AVR_DWBO, { hinweis: "§ 28a Abs. 1 AVR DWBO (20 gesetzl. + 11 Mehrurlaub)." }),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueBatKfRwl(stichtag) {
  const urlaub = stichtagAuswahl([
    { gueltigAb: "2025-01-01", gueltigBis: "2026-12-31", wert: 30, quelle: Q_BATKF_EKVW, hinweis: "§ 25 Abs. 1 Satz 2 BAT-KF (bis 31.12.2026)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 31, quelle: Q_BATKF_EKVW, hinweis: "§ 25 Abs. 1 Satz 2 BAT-KF ab 01.01.2027 (Fn. 73: ARR 28.05.2025, KABl. 2025 I Nr. 44 S. 70)." },
  ], stichtag, "arbeitstage_je_jahr", "Kein verifizierter Wert für den gewählten Stichtag.");

  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2025-04-01", gueltigBis: "2026-04-30", wert: { linearProzent: 3.0, mindestbetragEur: 110 }, quelle: Q_BATKF_RS9_2025 },
    { gueltigAb: "2026-05-01", gueltigBis: "2027-03-31", wert: { linearProzent: 2.8, mindestbetragEur: null }, quelle: Q_BATKF_RS9_2025 },
  ], stichtag, "entgeltrunde", "Laufzeit des RS 9/2025-Beschlusses endet mindestens am 31.03.2027; Folgeabschluss offen.");

  return {
    region: "bat-kf-rwl",
    name: "BAT-KF (Diakonie RWL — EKiR, EKvW, Lippische Landeskirche)",
    regelwerkTyp: "bat_kf_eigenstaendig",
    anwendungsbereich: "Eigenständiges kirchliches Tarifwerk (kein AVR.DD!) für EKiR, EKvW, Lippische Landeskirche und Diakonie RWL.",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_BATKF_EKVW.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag({ allgemein: 39, krankenhaeuser: 38.5 }, "stunden_je_woche", Q_BATKF_EKVW, { hinweis: "§ 6 Abs. 1–2 BAT-KF." }),
      ausgleichszeitraum: wertEintrag("1_kalenderjahr", "zeitraum", Q_BATKF_EKVW, { hinweis: "§ 6 Abs. 3 Satz 1 BAT-KF." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert("stunden", "Keine abweichende BAT-KF-Ruhezeit verifiziert; § 5 ArbZG (11 h) bleibt zwingende Untergrenze."),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_BATKF_EKVW, { hinweis: "§ 7 Abs. 5 BAT-KF." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_BATKF_EKVW),
    },
    zuschlaege: {
      bezugsbasis: wertEintrag("stufe_3_tabellenentgelt", "formel", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 BAT-KF (S-Gruppen: Erfahrungsstufe 1)." }),
      ueberstunden: wertEintrag({ "EG1-9_H1-2_SE2-14_SD2-14_S1-7": 30, "EG10-15_SE15-18_SD15-18_S8-9": 15 }, "prozent_staffel", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. a." }),
      nacht: wertEintrag(20, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. b." }),
      sonntag: wertEintrag(25, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. c." }),
      feiertagOhneFa: wertEintrag(135, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d (inkl. Oster-/Pfingstsonntag)." }),
      feiertagMitFa: wertEintrag(35, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d." }),
      vorfesttage24Und31Dez: wertEintrag(35, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. e (ab 06:00 Uhr)." }),
      samstag: wertEintrag(20, "prozent", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. f (13:00–21:00 Uhr, sofern keine Wechselschicht-/Schichtarbeit)." }),
      konkurrenzregel: wertEintrag("hoechster_aus_c_bis_f", "regel", Q_BATKF_EKVW, { hinweis: "§ 8 Abs. 1 Satz 3 BAT-KF." }),
    },
    schichtzulagen: {
      wechselschichtMonat: wertEintrag(200, "eur_je_monat", Q_BATKF_RS9_2025, { gueltigAb: "2025-07-01", gueltigBis: null, hinweis: "§ 8 Abs. 3 BAT-KF ab 01.07.2025 (nicht ständig: 1,18 €/h); Pflegepersonal § 8 Abs. 3a: 250 €/Monat (nicht ständig: 1,47 €/h)." }),
      schichtMonat: wertEintrag(100, "eur_je_monat", Q_BATKF_RS9_2025, { gueltigAb: "2025-07-01", gueltigBis: null, hinweis: "§ 8 Abs. 3 BAT-KF ab 01.07.2025 (nicht ständig: 0,59 €/h)." }),
    },
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "Anlage 5 und Anlage 6 (TV-Ärzte-KF) wurden in diesem Lauf nicht direkt ausgelesen; siehe avrOffeneDokumente()."),
    urlaub: {
      erholungsurlaub5TageWoche: urlaub,
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrBaden(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: "2027-02-28", wert: { linearProzent: 2.0 }, quelle: Q_BADEN_AR_AVR, hinweis: "AR-AVR Baden (Ergänzungstabelle 59116.pdf offen)." },
    { gueltigAb: "2027-03-01", gueltigBis: null, wert: { linearProzent: 4.0 }, quelle: Q_BADEN_AR_AVR, hinweis: "AR-AVR Baden (Ergänzungstabelle 59116.pdf offen)." },
  ], stichtag, "entgeltrunde", "Kein verifizierter Wert für den gewählten Stichtag.");

  return {
    region: "avr-baden",
    name: "AR-AVR Baden (Diakonisches Werk Baden)",
    regelwerkTyp: "avr_dd_regional_abweichend",
    anwendungsbereich: "Mitgliedseinrichtungen des Diakonischen Werkes der Evangelischen Landeskirche in Baden e. V. (921.200).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_BADEN_AR_AVR.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9 Abs. 1 Satz 1 (Abweichung liegt im Ausgleichszeitraum, nicht bei 39 h!)." }),
      ausgleichszeitraum: wertEintrag("24_wochen_oder_halbes_jahr", "zeitraum", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9 Abs. 1 Satz 3 (abweichend von 1 Kalenderjahr in AVR.DD Bund!)." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert("stunden", "Vollabgleich der badischen Abweichungen zu § 9a AVR.DD steht noch aus."),
    },
    nachtfenster: {
      von: offenerWert("uhrzeit", "Nicht direkt aus AR-AVR Baden verifiziert."),
      bis: offenerWert("uhrzeit", "Nicht direkt aus AR-AVR Baden verifiziert."),
    },
    zuschlaege: {
      vorfesttageOsternPfingstenOhneFa: wertEintrag(25, "prozent", Q_BADEN_AR_AVR, { hinweis: "AR-AVR zu § 20a Abs. 1 Buchst. d aa (nach 12:00 Uhr)." }),
      vorfesttageWeihnachtenNeujahrOhneFa: wertEintrag(100, "prozent", Q_BADEN_AR_AVR, { hinweis: "AR-AVR zu § 20a Abs. 1 Buchst. d bb (nach 12:00 Uhr)." }),
      uebrigeZuschlaege: offenerWert("prozent", "Übrige § 20a-Abweichungen und aktuelle Rundschreiben nicht vollständig geprüft."),
    },
    schichtzulagen: offenerWert("objekt", "Nicht direkt aus AR-AVR Baden verifiziert."),
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "Nicht direkt aus AR-AVR Baden verifiziert."),
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert("arbeitstage_je_jahr", "§ 28a Abs. 8 ergänzt, Grunddauer verweist auf AVR.DD — Vollabgleich offen."),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrWuerttemberg(stichtag) {
  return {
    region: "avr-wuerttemberg",
    name: "AVR-Württemberg — Erstes Buch (TVöD-VKA-orientiert)",
    regelwerkTyp: "avr_wuerttemberg_eigenstaendig",
    anwendungsbereich: "Diakonische Einrichtungen in Württemberg (kein AVR.DD-Abdruck, sondern TVöD-VKA-orientierte Eigenfassung).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: null,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde: offenerWert("entgeltrunde", "Online-Textausgabe nennt kein konsolidiertes 2026/2027-Standdatum."),
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_WUERTTEMBERG_6, { hinweis: "§ 6 Abs. 1 AVR-Wü/I (Abs. 1a: einvernehmliche Erhöhung bis 42 h möglich)." }),
      ausgleichszeitraum: offenerWert("zeitraum", "§ 6 Abs. 2 wurde in diesem Lauf nicht vollständig ausgelesen."),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert("stunden", "Nicht direkt aus AVR-Wü verifiziert; § 5 ArbZG (11 h) gilt als Untergrenze."),
    },
    nachtfenster: {
      von: offenerWert("uhrzeit", "§ 7 Abs. 5 AVR-Wü wurde nicht direkt ausgelesen."),
      bis: offenerWert("uhrzeit", "§ 7 Abs. 5 AVR-Wü wurde nicht direkt ausgelesen."),
    },
    zuschlaege: {
      bezugsbasis: wertEintrag("stufe_3_tabellenentgelt", "formel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 AVR-Wü/I." }),
      ueberstunden: wertEintrag({ "EG1-9b": 30, "EG9c-15Ue": 15 }, "prozent_staffel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. a i. V. m. Maßgabebestimmung." }),
      nacht: wertEintrag(20, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. b." }),
      sonntag: wertEintrag(25, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. c." }),
      feiertagOhneFa: wertEintrag(135, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d (Deckel gesamt 235 %)." }),
      feiertagMitFa: wertEintrag(35, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d." }),
      vorfesttage24Und31Dez: wertEintrag(35, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. e (ab 06:00 Uhr)." }),
      samstag: wertEintrag(20, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. f (13:00–21:00 Uhr, sofern keine Wechselschicht-/Schichtarbeit)." }),
      konkurrenzregel: wertEintrag("hoechster_aus_c_bis_f", "regel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 3." }),
    },
    schichtzulagen: offenerWert("objekt", "Nicht direkt aus konsolidierter Fassung mit Standdatum verifiziert."),
    bereitschaftUndRufbereitschaft: {
      rufbereitschaftPauschale: wertEintrag({ moBisFr: 2, saSoFt: 4 }, "stundenentgelte_je_tag", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 3 Satz 2." }),
      bereitschaftsdienstStufen: offenerWert("faktor_staffel", "Nicht direkt ausgelesen."),
    },
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert("arbeitstage_je_jahr", "Nicht direkt ausgelesen."),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrKwHessen(stichtag) {
  const anlage9Tabelle = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: AVRKW_ANLAGE9_20260101, quelle: Q_ARKDH_ANLAGE9, hinweis: "Anlage 9 AVR.KW (39-h-Woche), gilt bis zur Beschlussfassung neuer Tabellen, mind. bis 30.06.2027." },
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: null, quelle: Q_ARKDH_ANLAGE9, hinweis: "Mindestlaufzeit endete am 30.06.2027; Folgebeschluss der ARK.DH prüfen." },
  ], stichtag, "tabelle_eur_je_stunde", "Für Stichtage vor 2026-01-01 ist die Tabelle 2024-09-01 nicht als aktive 2026/2027-Referenz geladen.");

  const nacht = stichtagAuswahl([
    { gueltigAb: null, gueltigBis: "2025-12-31", wert: 1.37, quelle: Q_AVRKW_EKHN, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. e) AVR.KW (bis 31.12.2025, 21:00–06:00 Uhr)." },
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 3.0, quelle: Q_AVRKW_EKHN, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. e) AVR.KW (ab 01.01.2026, 21:00–06:00 Uhr)." },
  ], stichtag, "eur_je_stunde", "Kein verifizierter Wert für den gewählten Stichtag.");

  const samstag = stichtagAuswahl([
    { gueltigAb: null, gueltigBis: "2025-12-31", wert: 0.69, quelle: Q_AVRKW_EKHN, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. f) AVR.KW (bis 31.12.2025, 13:00–21:00 Uhr)." },
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 0.72, quelle: Q_AVRKW_EKHN, hinweis: "§ 20a Abs. 1 Satz 2 Buchst. f) AVR.KW (ab 01.01.2026, 13:00–21:00 Uhr)." },
  ], stichtag, "eur_je_stunde", "Kein verifizierter Wert für den gewählten Stichtag.");

  const wechselschichtMonat = stichtagAuswahl([
    { gueltigAb: null, gueltigBis: "2025-12-31", wert: 109.39, quelle: Q_AVRKW_EKHN, hinweis: "§ 20 Abs. 1 AVR.KW (bis 31.12.2025; Ø ≥ 40 Nachtschicht-Std. in je 5 Wochen)." },
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 115.0, quelle: Q_AVRKW_EKHN, hinweis: "§ 20 Abs. 1 AVR.KW (ab 01.01.2026; Ø ≥ 40 Nachtschicht-Std. in je 5 Wochen)." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: null, gueltigBis: "2025-12-31", wert: { weUnterbrechungOder40Nacht7Wo: 65.64, spanne18h: 49.23, spanne13h: 38.29 }, quelle: Q_AVRKW_EKHN, hinweis: "§ 20 Abs. 2–3 AVR.KW (bis 31.12.2025)." },
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: { weUnterbrechungOder40Nacht7Wo: 68.27, spanne18h: 51.2, spanne13h: 39.82 }, quelle: Q_AVRKW_EKHN, hinweis: "§ 20 Abs. 2–3 AVR.KW (ab 01.01.2026)." },
  ], stichtag, "eur_je_monat", "Kein verifizierter Wert für den gewählten Stichtag.");

  return {
    region: "avr-kw-hessen",
    name: "AVR.KW (Kurhessen-Waldeck / ARK.DH)",
    regelwerkTyp: "avr_kw_regional",
    anwendungsbereich: "Diakonische Einrichtungen in Kurhessen-Waldeck (inkl. stationäre Altenhilfe und Diakoniestationen laut Anlage 9).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_AVRKW_EKHN.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde: offenerWert("entgeltrunde", "Haupttext (document/40072), Anlage 8 (document/56856) und Anlage 9 sind verifiziert; Gesamt-Entgeltrunde/Anlage 2 wurde nicht separat ausgelesen."),
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 1 Satz 1 AVR.KW (ausschl. Pausen); bestätigt durch Anlage 9." }),
      ausgleichszeitraum: wertEintrag("24_wochen_oder_halbes_jahr", "zeitraum", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 1 Satz 2–3 AVR.KW (Beginn/Ende im Voraus festzulegen)." }),
      maxTagesstundenRegel: wertEintrag(8, "stunden_je_tag", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 2 Satz 1 AVR.KW." }),
      maxTagesstundenVerlaengert: wertEintrag(10, "stunden_je_tag", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 2 Satz 1–4, 6 AVR.KW (Ø 8 h täglich in 12 Mon.; über 10 h per DV bei Arbeitsbereitschaft Ø ≥ 2 h/Tag bis Ø 48 h/Wo.)." }),
      jahresArbeitszeitkonto: wertEintrag({ plusFaktorWochenAz: 5, minusFaktorWochenAz: 1.5, vollzeitPlusStd: 195, vollzeitMinusStd: 58.5 }, "objekt", Q_AVRKW_EKHN, { hinweis: "§ 9h Abs. 2, 4 AVR.KW (per DV statt 24-Wochen-/Halbjahresausgleich)." }),
      heimeJugendhilfeMaxTagesstunden: wertEintrag(16, "stunden_je_tag", Q_AVRKW_EKHN, { hinweis: "§ 9e Abs. 1–2 AVR.KW (Ø max. 48 h/Wo. in 12 Kalendermonaten; >10 h soll ≤7×/Mo.; nicht >2× >12 h hintereinander; per DV inkl. BD bis 24 h)." }),
      freieSonntageProMonatSoll: wertEintrag(2, "sonntage_je_monat", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 5 Satz 2–3, 5 AVR.KW (Ersatzruhe Sonntag: nächste/übernächste Woche; Wochenfeiertag: laufende/folgende Woche)." }),
      vorfesttageDienstbefreiung: wertEintrag({ ganztaegig: ["10-31", "12-24", "12-31"], ab12Uhr: ["tag_vor_ostersonntag", "tag_vor_pfingstsonntag"] }, "objekt", Q_AVRKW_EKHN, { hinweis: "§ 9a Abs. 2 Satz 1–2 AVR.KW (soweit dienstlich/betrieblich zulässig, sonst Freizeitausgleich)." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: wertEintrag(11, "stunden", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 3 Satz 3 AVR.KW." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(10, "stunden", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 3 Satz 4 AVR.KW (Ausgleich binnen 4 Wochen auf ≥ 12 h)." }),
      ruhezeitKuerzungDvMinStunden: wertEintrag(9, "stunden", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 3 Satz 5–6 AVR.KW (Ausgleich längstens 8 Wochen; max. 1×/Wo. oder 2×/14 Tage)." }),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 7 Unterabs. 5 AVR.KW (Nachtarbeitnehmer-Schutz nach § 9f Abs. 1–2: 23:00–06:00 Uhr > 2 h, ≥ 48 Tage/Jahr)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVRKW_EKHN, { hinweis: "§ 9 Abs. 7 Unterabs. 5 AVR.KW." }),
    },
    zuschlaege: {
      ueberstunden: wertEintrag({ "EG1-3": 30, "EG4-7": 25, EG8: 20, "EG9-13": 15 }, "prozent_staffel", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. a) AVR.KW; Euro-Beträge siehe Anlage 9 AVR.KW S. 3 (ark-dh.de)." }),
      sonntag: wertEintrag({ "EG1-3": 30, "EG4-13": 25 }, "prozent_staffel", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. b) AVR.KW (Stand 2026-09-21, ABl. EKKW 2026 S. 162 Nr. 115); bestätigt über Euro-Verhältnis Anlage 9 AVR.KW S. 3." }),
      feiertagAmSonntagOhneFa: wertEintrag(150, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c) bb) AVR.KW." }),
      feiertagAmSonntagMitFa: wertEintrag(50, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c) bb) AVR.KW." }),
      feiertagWerktagOhneFa: wertEintrag(135, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c) aa) AVR.KW (inkl. Ostersonntag/Pfingstsonntag)." }),
      feiertagWerktagMitFa: wertEintrag(35, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c) aa) AVR.KW." }),
      vorfesttageOsternPfingsten: wertEintrag(25, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. d) aa) AVR.KW (nach 12:00 Uhr ohne FZA nach § 9a)." }),
      vorfesttageWeihnachtenNeujahr: wertEintrag(100, "prozent", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. d) bb) AVR.KW (nach 12:00 Uhr ohne FZA nach § 9a)." }),
      nacht,
      samstag,
      konkurrenzregel: wertEintrag("hoechster_aus_b_c_d_f_keine_zeitzuschlaege_fuer_bd_rb", "regel", Q_AVRKW_EKHN, { hinweis: "§ 20a Abs. 2 Unterabs. 1–3 AVR.KW: bei b)–d), f) nur höchster Zuschlag; keine Zeitzuschläge für BD einschl. geleisteter Arbeit und RB." }),
    },
    schichtzulagen: {
      wechselschichtMonat,
      schichtMonat,
      vertretungszuschlaege: wertEintrag({ stufeI: 30, stufeII: 45 }, "eur_je_bereitschaft", Q_AVRKW_EKHN, { hinweis: "§ 20b Abs. 1 AVR.KW (Vertretungsbereitschaft max. 3/Monat; II bei Abruf)." }),
    },
    bereitschaftUndRufbereitschaft: {
      anlage: "Anlage 8 AVR.KW (Teil A & Teil B)",
      stufenTeilA: wertEintrag(
        [
          { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.15, hinweis: "Stufe A→B bei Ø > 3 Inanspruchnahmen in 22:00–06:00 Uhr." },
          { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.25 },
          { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.40 },
          { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.55 },
        ],
        "faktor_staffel",
        Q_AVRKW_ANLAGE8,
        { hinweis: "Anlage 8 AVR.KW, Teil A (3)." },
      ),
      monatsstaffelZuschlagTeilA: wertEintrag(
        [
          { vonDienst: 1, bisDienst: 8, zusatzFaktor: 0.25 },
          { vonDienst: 9, bisDienst: 12, zusatzFaktor: 0.35 },
          { vonDienst: 13, bisDienst: null, zusatzFaktor: 0.45 },
        ],
        "faktor_staffel",
        Q_AVRKW_ANLAGE8,
        { hinweis: "Anlage 8 AVR.KW, Teil A (3), (6); Zuschlag > 4 Std.: 10 €/Dienst." },
      ),
      bdHoechstzahlenTeilA: wertEintrag(
        {
          stufenBD: { schnittMonat: 6, maxMonat: 8, maxJahr: 72 },
          patientengefaehrdung: { schnittMonat: 8, maxMonat: 10, maxJahr: 96 },
          teilzeitBis16hWoche: { schnittMonat: 3, maxJahr: 36 },
        },
        "objekt",
        Q_AVRKW_ANLAGE8,
        { hinweis: "Anlage 8 AVR.KW, Teil A (2) (Sätze 3, 5, 7)." },
      ),
      maxTagesdauerStunden: wertEintrag({ ohneDv: 16, mitDv: 24, optOutWocheDurchschnitt: 58 }, "stunden", Q_AVRKW_ANLAGE8, { hinweis: "Anlage 8 AVR.KW, Teil A (2) (Opt-out ohne Ausgleich per DV+Einwilligung in 12 Mon.)." }),
      rufbereitschaftFaktor: wertEintrag(0.125, "faktor", Q_AVRKW_ANLAGE8, { hinweis: "Anlage 8 AVR.KW, Teil A (9)–(10), Teil B (7)–(9): max. 12 RB/Monat; Ruhezeitkürzung ≤ ½ binnen 8 Wochen; Teil B BD+RB zusammen i. d. R. ≤ 12×/Monat." }),
    },
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(30, "arbeitstage_je_jahr", Q_AVRKW_EKHN, { hinweis: "§ 28a Abs. 1–2 AVR.KW (Altbestand vor 31.12.2011 / 50 J. am 31.12.2012 bei entspr. Praxis: 33 AT)." }),
      zusatzurlaubNachtStaffel: wertEintrag(
        {
          schichtWechselschicht: [
            { abStunden: 110, tage: 1 },
            { abStunden: 220, tage: 2 },
            { abStunden: 330, tage: 3 },
            { abStunden: 450, tage: 4 },
          ],
          sonstige: [
            { abStunden: 150, tage: 1 },
            { abStunden: 300, tage: 2 },
            { abStunden: 450, tage: 3 },
            { abStunden: 600, tage: 4 },
          ],
          alterszuschlagAb50Lj: 1,
          deckel: 4,
          deckelMitAlter: 5,
        },
        "objekt",
        Q_AVRKW_EKHN,
        { hinweis: "§ 28b Abs. 1–5 AVR.KW (21:00–06:00 Uhr; keine Anrechnung von Überstunden/BD/RB)." },
      ),
    },
    anlage9Tabelle,
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrHnHessen(stichtag) {
  return {
    region: "avr-hn-hessen",
    name: "AVR.HN (Diakonie Hessen und Nassau / ARK.DH)",
    regelwerkTyp: "avr_hn_regional",
    anwendungsbereich: "Mitgliedseinrichtungen der Diakonie in Hessen und Nassau (DH 2.2.1, EKHN).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_AVRHN_EKHN.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde: offenerWert("entgeltrunde", "Haupttext §§ 13–48 (document/40276, Stand 2026-09-21) ist verifiziert; gesonderte Entgelttabellen/Entgeltrunden 2026/2027 nicht separat extrahiert."),
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_AVRHN_EKHN, { hinweis: "§ 13 Abs. 1–3 AVR.HN (ohne Pausen; bei erhebl. Arbeitsbereitschaft Ø 48 h/Wo.)." }),
      ausgleichszeitraum: wertEintrag("12_monate", "zeitraum", Q_AVRHN_EKHN, { hinweis: "§ 13 Abs. 1–3 AVR.HN (abweichend einzelvertraglich/DV möglich)." }),
      arbeitszeitkontenZulaessig: wertEintrag(true, "boolean", Q_AVRHN_EKHN, { hinweis: "§ 14 AVR.HN (durch DV oder einzelvertraglich einführbar)." }),
      maxTagesstundenRegel: wertEintrag(8, "stunden_je_tag", Q_AVRHN_EKHN, { hinweis: "§ 17 Abs. 1–2 AVR.HN." }),
      maxTagesstundenVerlaengert: wertEintrag(10, "stunden_je_tag", Q_AVRHN_EKHN, { hinweis: "§ 17 Abs. 1–2 AVR.HN (Ø 39 h/Wo. in 12 Kalendermonaten)." }),
      heimeWohngruppenMaxTagesstunden: wertEintrag(16, "stunden_je_tag", Q_AVRHN_EKHN, { hinweis: "§ 17 Abs. 1–2 AVR.HN (§§ 27 ff. SGB VIII; >16 h → i. d. R. 24 h Ruhezeit oder Ausgleich 6 Mon.)." }),
      vorfesttageGanztaegigFrei: wertEintrag(["10-31", "12-24", "12-31"], "daten_mm_dd", Q_AVRHN_EKHN, { hinweis: "§ 16 Abs. 2 AVR.HN (soweit betrieblich zulässig, sonst Freizeitausgleich)." }),
      freieSonntageProMonatSoll: wertEintrag(2, "sonntage_je_monat", Q_AVRHN_EKHN, { hinweis: "§ 25 Abs. 2 AVR.HN (soweit dienstlich/betrieblich zulässig)." }),
    },
    ruhezeitUndPausen: {
      pausenRegel: wertEintrag({ ab6Bis9hMin: 30, ab9hMin: 45, mindestAbschnittMin: 15 }, "objekt", Q_AVRHN_EKHN, { hinweis: "§ 19 Abs. 1 AVR.HN (Schicht/Pflege ggf. Kurzpausen)." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_AVRHN_EKHN, { hinweis: "§ 20 Abs. 1 AVR.HN." }),
      ruhezeitKuerzungMinStunden: wertEintrag(9, "stunden", Q_AVRHN_EKHN, { hinweis: "§ 20 Abs. 2–4 AVR.HN (Ausgleich 8 Wo.; nach >12 h inkl. BD zwingend ≥ 11 h; RB-Kürzung ≤ ½ binnen 8 Wo.)." }),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_AVRHN_EKHN, { hinweis: "§ 25 Abs. 9 AVR.HN." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVRHN_EKHN, { hinweis: "§ 25 Abs. 9 AVR.HN." }),
    },
    zuschlaege: {
      ueberstunden: wertEintrag({ "E1-E7": 25, "E8-E11": 12.5 }, "prozent_staffel", Q_AVRHN_EKHN, { hinweis: "§ 32 Abs. 2 AVR.HN (E12–E14 / A1–A4 nur bei Einzelvereinbarung)." }),
      sonntag: wertEintrag(25, "prozent", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 1 Nr. 1 a) AVR.HN." }),
      feiertagWerktag: wertEintrag(35, "prozent", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 1 Nr. 1 b) AVR.HN (inkl. Ostersonntag/Pfingstsonntag)." }),
      feiertagAmSonntag: wertEintrag(50, "prozent", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 1 Nr. 1 c) AVR.HN." }),
      nacht: wertEintrag(3.0, "eur_je_stunde", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 1 Nr. 2 AVR.HN (21:00–06:00 Uhr)." }),
      samstag: wertEintrag(0.78, "eur_je_stunde", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 1 Nr. 3 AVR.HN (13:00–21:00 Uhr; Abweichung zu AVR.KW 0,72 €/Std.!)." }),
      bdNachtzuschlagAerzteEurJeStd: wertEintrag(3.0, "eur_je_stunde", Q_AVRHN_EKHN, { hinweis: "§ 33 Abs. 4 Satz 1, 4 AVR.HN (Ausnahme für Ärztinnen/Ärzte im BD einschl. geleisteter Arbeit)." }),
    },
    schichtzulagen: {
      wechselschichtMonat: wertEintrag(150.0, "eur_je_monat", Q_AVRHN_EKHN, { hinweis: "§ 36 Abs. 1–2 AVR.HN (Ø ≥ 39 Nacht-Std. in je 5 Wochen)." }),
      schichtMonat: wertEintrag({ weUnterbrechungOder39Nacht7Wo: 75.92, spanne18h: 55.73, spanne13h: 43.88 }, "eur_je_monat", Q_AVRHN_EKHN, { hinweis: "§ 36 Abs. 1–2 AVR.HN." }),
      vertretungszuschlaege: wertEintrag({ stufeI: 30, stufeII: 45, stufeIII: 60 }, "eur_je_bereitschaft_bzw_dienst", Q_AVRHN_EKHN, { hinweis: "§ 33a Abs. 1–2 AVR.HN (I/II max. 3/Monat; III kurzfristig ≤ 48 h Vorlauf)." }),
    },
    bereitschaftUndRufbereitschaft: {
      bdAllgemein: wertEintrag({ faktorStandard: 0.15, ab8BdFaktor: 0.25, heimeNachtBd: 0.25, heimeAb9NachtBd: 0.4, maxWocheDurchschnitt12Mon: 48, heimeMaxNachtBdMonat: 12 }, "objekt", Q_AVRHN_EKHN, { hinweis: "§ 23 Abs. 2, 6 & § 34 Abs. 1–2 AVR.HN." }),
      stufenKrankenhaus: wertEintrag(
        [
          { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.15 },
          { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.25 },
          { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.40 },
          { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.55 },
        ],
        "faktor_staffel",
        Q_AVRHN_EKHN,
        { hinweis: "§ 34 Abs. 3 AVR.HN." },
      ),
      krankenhausGrenzenOhneDv: wertEintrag(
        {
          stufeAB: { maxTagStd: 16, optOutWocheStd: 58, maxBdMonat: 7 },
          stufeCD: { maxTagStd: 13, optOutWocheStd: 54, maxBdMonat: 6 },
          umrechnungRbZuBd: "2_rb_gleich_1_bd",
        },
        "objekt",
        Q_AVRHN_EKHN,
        { hinweis: "§ 23 Abs. 7 AVR.HN (Ärzte/Pflege/MTD/PTD ohne DV)." },
      ),
      monatsstaffelKrankenhaus: wertEintrag(
        {
          aerzte: [
            { vonDienst: 1, bisDienst: 12, zusatzFaktor: 0.35 },
            { vonDienst: 13, bisDienst: null, zusatzFaktor: 0.45 },
          ],
          pflegeMtdPtd: [
            { vonDienst: 1, bisDienst: 8, zusatzFaktor: 0.25 },
            { vonDienst: 9, bisDienst: 12, zusatzFaktor: 0.35 },
            { vonDienst: 13, bisDienst: null, zusatzFaktor: 0.45 },
          ],
          zuschlagUeber4StdEur: 10,
        },
        "objekt",
        Q_AVRHN_EKHN,
        { hinweis: "§ 34 Abs. 3, 5 AVR.HN (10 €/Dienst nicht für Ärztinnen/Ärzte)." },
      ),
      rufbereitschaftFaktor: wertEintrag(
        { standard: 0.01, anArbeitsstelle: 0.125, einsatzInklWegezeit: 1.0, krankenhausMaxProMonat: 12 },
        "objekt",
        Q_AVRHN_EKHN,
        { hinweis: "§ 20 Abs. 5, § 35 Abs. 1–2 AVR.HN." },
      ),
    },
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(30, "arbeitstage_je_jahr", Q_AVRHN_EKHN, { hinweis: "§ 47 Abs. 1–1b AVR.HN (20 AT gesetzl. + 10 AT Mehrurlaub)." }),
      gewerkschaftstag: wertEintrag(1, "arbeitstage_je_jahr", Q_AVRHN_EKHN, { hinweis: "§ 47a AVR.HN (Gewerkschafts-/Verbandsmitglieder, Stichtag 01.10.)." }),
      zusatzurlaubNachtStaffel: wertEintrag(
        {
          staendigeWechselschichtSchicht5Tage: [87, 130, 173, 195],
          staendigeWechselschichtSchicht6Tage: [104, 156, 208, 234],
          schichtUnregelmaessigNachtStd: [110, 220, 330, 450],
          sonstigeNachtStd: [150, 300, 450, 600],
          alterszuschlagAb50Lj: 1,
          deckel: 4,
          deckelMitAlter: 5,
        },
        "objekt",
        Q_AVRHN_EKHN,
        { hinweis: "§ 48 Abs. 1–7 AVR.HN (21:00–06:00 Uhr → 1–4 AT, ab 50. Lj. +1 AT)." },
      ),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueKtdNord(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: "2027-03-31", wert: { linearProzent: 3.0 }, quelle: Q_VKDN_KTD_AETV31 },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: { linearProzent: 2.0 }, quelle: Q_VKDN_KTD_AETV31 },
  ], stichtag, "entgeltrunde", "Außerhalb Laufzeit ÄTV Nr. 31 (01.03.2026–31.12.2027).");

  const nacht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 15, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 12 Abs. 1 d KTD (von E 8 Stufe 1 bzw. Anlage 5 Ä 1 Stufe 1)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 17.5, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 12 Abs. 1 d KTD ab 01.04.2027." },
  ], stichtag, "prozent_e8_stufe1", "Außerhalb Laufzeit ÄTV Nr. 31.");

  const sonntag = stichtagAuswahl([
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 50, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 12 Abs. 1 a KTD ab 01.04.2027." },
  ], stichtag, "prozent", "Vorwert vor 2027-04-01 ist in ÄTV Nr. 31 nicht beziffert (Konsolidierter KTD-Text offen).");

  const schicht = stichtagAuswahl([
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 80, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 13 Abs. 1 KTD ab 01.04.2027." },
  ], stichtag, "eur_je_monat", "Vorwert vor 2027-04-01 offen.");

  const wechselschicht = stichtagAuswahl([
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 140, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 13 Abs. 2 KTD ab 01.04.2027." },
  ], stichtag, "eur_je_monat", "Vorwert vor 2027-04-01 offen.");

  const bdFaktor = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 0.45, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 11 Abs. 2 a KTD (außerhalb Krankenhäusern)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 0.5, quelle: Q_VKDN_KTD_AETV31, hinweis: "§ 11 Abs. 2 a KTD ab 01.04.2027 (außerhalb Krankenhäusern)." },
  ], stichtag, "faktor", "Außerhalb Laufzeit ÄTV Nr. 31.");

  return {
    region: "ktd-nord",
    name: "KTD — Kirchlicher Tarifvertrag Diakonie (Norddeutschland / VKDN)",
    regelwerkTyp: "ktd_eigenstaendig",
    anwendungsbereich: "Eigenständiger Gewerkschaftstarifvertrag (kein AVR.DD!) für VKDN-Mitglieder (Schleswig-Holstein, Hamburg, Nordkirche).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_VKDN_KTD_AETV31.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    arbeitszeit: {
      wochenstundenVollzeit: offenerWert("stunden_je_woche", "Konsolidierter KTD-Manteltext offen (Hinweis: Teiler 1/169,58 laut § 14 Abs. 4 Satz 3 ÄTV Nr. 31)."),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert("stunden", "Konsolidierter KTD-Manteltext offen."),
    },
    nachtfenster: {
      von: wertEintrag("20:00", "uhrzeit", Q_VKDN_KTD_AETV31, { hinweis: "§ 12 Abs. 1 d KTD (ÄTV Nr. 31 S. 4)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_VKDN_KTD_AETV31),
    },
    zuschlaege: {
      nacht,
      sonntag,
      ueberstunden: offenerWert("prozent", "Konsolidierter KTD-Manteltext offen."),
      feiertag: offenerWert("prozent", "Konsolidierter KTD-Manteltext offen."),
      samstag: offenerWert("prozent", "Konsolidierter KTD-Manteltext offen."),
    },
    schichtzulagen: {
      wechselschichtMonat: wechselschicht,
      schichtMonat: schicht,
    },
    bereitschaftUndRufbereitschaft: {
      bdFaktorAusserhalbKrankenhaus: bdFaktor,
    },
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert("arbeitstage_je_jahr", "Konsolidierter KTD-Manteltext offen."),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueTvDnNiedersachsen(stichtag) {
  return {
    region: "tv-dn-niedersachsen",
    name: "TV DN — Tarifvertrag Diakonie Niedersachsen (DDN)",
    regelwerkTyp: "tv_dn_eigenstaendig",
    anwendungsbereich: "Eigenständiger Tarifvertrag (kein AVR.DD!) für DDN-Mitgliedsunternehmen in Niedersachsen (Stand 11. ÄTV ab 01.04.2024; neuere ÄTV 2025–2027 offen).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_TVDN_11.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde: offenerWert("entgeltrunde", "12./13. Änderungstarifverträge 2025–2027 noch nicht über DDN-Direktlink verifiziert."),
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(38.5, "stunden_je_woche", Q_TVDN_11, { hinweis: "§ 9 Abs. 1 TV DN (per DV 40 h mit Ausgleichstagen nach § 11 Abs. 2)." }),
      ausgleichszeitraum: wertEintrag("8_wochen", "zeitraum", Q_TVDN_11, { hinweis: "§ 11 Abs. 1 TV DN (ohne Gleitzeit/Budget/Konto)." }),
      hoechstarbeitszeitZweiWochen: wertEintrag(96, "stunden_je_14_tage", Q_TVDN_11, { hinweis: "§ 8 Abs. 14 TV DN." }),
      freieTagePro14Tage: wertEintrag(4, "tage_je_14_tage", Q_TVDN_11, { hinweis: "§ 12 Abs. 1 TV DN (je 2 zusammenhängend, mind. 1 Sonntag)." }),
      ueberstundenAusgleichWochen: wertEintrag(12, "wochen", Q_TVDN_11, { hinweis: "§ 16 Abs. 2 TV DN." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: wertEintrag(11, "stunden", Q_TVDN_11, { hinweis: "§ 15 Abs. 1 TV DN." }),
      ruhezeitKuerzungDvOhneRbMinStunden: wertEintrag(10, "stunden", Q_TVDN_11, { hinweis: "§ 15 Abs. 2 TV DN (Ausgleich 8 Wochen)." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(9, "stunden", Q_TVDN_11, { hinweis: "§ 15 Abs. 3 TV DN (max. 2×/2 Wochen, Ausgleich 8 Wochen)." }),
    },
    nachtfenster: {
      von: wertEintrag("22:00", "uhrzeit", Q_TVDN_11, { hinweis: "§ 8 Abs. 3 TV DN." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_TVDN_11),
    },
    zuschlaege: {
      ueberstunden: wertEintrag({ "E1-E4": 30, "E5-E8a": 25, "E9-E14_AI-AIV": 15 }, "prozent_staffel", Q_TVDN_11, { hinweis: "§ 17 Abs. 5 Buchst. a." }),
      sonntag: wertEintrag(25, "prozent", Q_TVDN_11, { hinweis: "§ 17 Abs. 5 Buchst. b." }),
      feiertag: wertEintrag(35, "prozent", Q_TVDN_11, { hinweis: "§ 17 Abs. 5 Buchst. c (inkl. Ostersonntag, Pfingstsonntag)." }),
      nacht: wertEintrag({ krankenhaeuser: 25, sonstige: 20 }, "prozent_staffel", Q_TVDN_11, { hinweis: "§ 17 Abs. 5 Buchst. d (22:00–06:00 Uhr)." }),
      samstag: wertEintrag(null, "prozent", Q_TVDN_11, { hinweis: "Kein Samstagszuschlag in § 17 Abs. 5 TV DN (Stand 11. ÄTV)." }),
    },
    schichtzulagen: {
      schichtMonat: wertEintrag({ spanne18h: 46.02, spanne13h: 35.79 }, "eur_je_monat", Q_TVDN_11, { hinweis: "§ 17 Abs. 3 TV DN (Stand 11. ÄTV)." }),
      vertretungszuschlaege: wertEintrag({ moFr6Bis22: 100, sonstUndFeiertag: 120 }, "eur_je_dienst", Q_TVDN_11, { hinweis: "§ 17 Abs. 1 TV DN (<48 h, freiwillig)." }),
    },
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "Anlage IV TV DN wurde in diesem Lauf nicht im Detail ausgelesen."),
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert("arbeitstage_je_jahr", "§ 32 TV DN wurde in diesem Lauf nicht direkt ausgelesen."),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrMitteldeutschland(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: { linearProzent: 3.0, mindestbetragEur: 100 }, quelle: Q_MD_PRESSE_20250630, hinweis: "Pressemitteilung 30.06.2025 (~35.000 Mitarbeitende); Azubis +3,0 % mind. 50 €." },
    { gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", wert: { linearProzent: 2.8, mindestbetragEur: null }, quelle: Q_MD_PRESSE_20250630, hinweis: "Pressemitteilung 30.06.2025; Azubis +2,8 %." },
  ], stichtag, "entgeltrunde", "Außerhalb Pressemitteilung-Zeitraum 2026–2027.");

  return {
    region: "avr-mitteldeutschland",
    name: "AVR Diakonie Mitteldeutschland (EKM)",
    regelwerkTyp: "avr_regional_offen",
    anwendungsbereich: "Einrichtungen der Diakonie Mitteldeutschland (Volltext unterliegt Verlagsurheberrecht Hüthig Jehle Rehm GmbH).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_MD_PRESSE_20250630.fassungStand,
      epistemischerStatus: "offen",
    },
    entgeltrunde,
    arbeitszeit: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    ruhezeitUndPausen: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    nachtfenster: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    zuschlaege: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    schichtzulagen: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    urlaub: offenerWert("objekt", "Konsolidierter AVR-Volltext nicht frei abrufbar; siehe avrOffeneDokumente()."),
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueOffeneRegion(region, name, anwendungsbereich, stichtag, grund) {
  return {
    region,
    name,
    regelwerkTyp: "avr_regional_offen",
    anwendungsbereich,
    gueltigkeit: {
      stichtag,
      primaerquelleStand: null,
      epistemischerStatus: "offen",
    },
    entgeltrunde: offenerWert("entgeltrunde", grund),
    arbeitszeit: offenerWert("objekt", grund),
    ruhezeitUndPausen: offenerWert("objekt", grund),
    nachtfenster: offenerWert("objekt", grund),
    zuschlaege: offenerWert("objekt", grund),
    schichtzulagen: offenerWert("objekt", grund),
    bereitschaftUndRufbereitschaft: offenerWert("objekt", grund),
    urlaub: offenerWert("objekt", grund),
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

/* ==========================================================================
   REGIONS-REGISTRY & ALIASE
   ========================================================================== */

const REGION_BAUER = Object.freeze({
  "avr-dd-bund": baueAvrDdBund,
  "avr-dd-bund-aerzte": baueAvrDdBundAerzte,
  "avr-dwbo": baueAvrDwbo,
  "bat-kf-rwl": baueBatKfRwl,
  "avr-baden": baueAvrBaden,
  "avr-wuerttemberg": baueAvrWuerttemberg,
  "avr-kw-hessen": baueAvrKwHessen,
  "avr-hn-hessen": baueAvrHnHessen,
  "ktd-nord": baueKtdNord,
  "tv-dn-niedersachsen": baueTvDnNiedersachsen,
  "avr-bayern": (stichtag) => baueOffeneRegion(
    "avr-bayern",
    "AVR-Bayern (Diakonisches Werk Bayern / ARK Bayern)",
    "Diakonische Einrichtungen in Bayern (Online-PDF unter verlinkter URL lieferte HTTP 404).",
    stichtag,
    "AVR_Bayern_Onlineversion_03.11.2026.pdf lieferte am 2026-12-27 HTTP 404; keine Werte aus Such-Snippets übernommen; siehe avrOffeneDokumente().",
  ),
  "avr-mitteldeutschland": baueAvrMitteldeutschland,
});

export const AVR_REGIONEN = Object.freeze(Object.keys(REGION_BAUER));

const REGION_ALIASE = Object.freeze({
  bund: "avr-dd-bund",
  deutschland: "avr-dd-bund",
  "avr-dd": "avr-dd-bund",
  "avr.dd": "avr-dd-bund",
  "avr-dd-bundesrahmen": "avr-dd-bund",
  aerzte: "avr-dd-bund-aerzte",
  "anlage-8a": "avr-dd-bund-aerzte",
  "avr-dd-aerzte": "avr-dd-bund-aerzte",
  dwbo: "avr-dwbo",
  ekbo: "avr-dwbo",
  berlin: "avr-dwbo",
  brandenburg: "avr-dwbo",
  rwl: "bat-kf-rwl",
  "bat-kf": "bat-kf-rwl",
  ekir: "bat-kf-rwl",
  ekvw: "bat-kf-rwl",
  lippe: "bat-kf-rwl",
  baden: "avr-baden",
  "ar-avr": "avr-baden",
  wuerttemberg: "avr-wuerttemberg",
  württemberg: "avr-wuerttemberg",
  "avr-wue": "avr-wuerttemberg",
  "avr-wü": "avr-wuerttemberg",
  "avr-kw": "avr-kw-hessen",
  "avr.kw": "avr-kw-hessen",
  "kurhessen-waldeck": "avr-kw-hessen",
  "hessen-kw": "avr-kw-hessen",
  "ark-dh": "avr-kw-hessen",
  "avr-hn": "avr-hn-hessen",
  "avr.hn": "avr-hn-hessen",
  "hessen-nassau": "avr-hn-hessen",
  nord: "ktd-nord",
  ktd: "ktd-nord",
  vkdn: "ktd-nord",
  hamburg: "ktd-nord",
  "schleswig-holstein": "ktd-nord",
  niedersachsen: "tv-dn-niedersachsen",
  "tv-dn": "tv-dn-niedersachsen",
  tvdn: "tv-dn-niedersachsen",
  ddn: "tv-dn-niedersachsen",
  bayern: "avr-bayern",
  "ark-bayern": "avr-bayern",
  mitteldeutschland: "avr-mitteldeutschland",
  ekm: "avr-mitteldeutschland",
});

/* ==========================================================================
   ÖFFENTLICHE REINE FUNKTIONEN
   ========================================================================== */

/**
 * Liefert die quellenbelegte AVR-Diakonie- bzw. regionale ARK-Referenz für eine Region
 * und einen Stichtag (JJJJ-MM-TT). Arbeitet streng fail-closed:
 *   - Ungültiger Stichtag → `{ ok: false, fehler, region: null, stichtag: null, daten: null }`.
 *   - Unbekannte oder gefährliche Region → `{ ok: false, fehler, region: null, stichtag, daten: null }`.
 *   - Nicht verifizierte / unzugängliche Dokumente tragen durchgängig `wert: null`.
 *
 * @param {string} region
 * @param {string} [stichtag] ISO-Datum JJJJ-MM-TT (Standard: `AVR_QUELLEN_STAND`).
 */
export function avrDiakonieFuerRegion(region, stichtag = AVR_QUELLEN_STAND) {
  if (!istDatumGueltig(stichtag)) {
    return tiefFrieren({
      ok: false,
      fehler: "Ungültiger Stichtag (erwartet gültiges Kalenderdatum JJJJ-MM-TT).",
      region: null,
      stichtag: null,
      daten: null,
    });
  }
  if (typeof region !== "string" || !region.trim()) {
    return tiefFrieren({
      ok: false,
      fehler: "Region fehlt oder ist keine Zeichenkette.",
      region: null,
      stichtag,
      daten: null,
    });
  }

  const norm = region.trim().toLowerCase();
  if (VERBOTENE_SCHLUESSEL.has(norm)) {
    return tiefFrieren({
      ok: false,
      fehler: "Unzulässiger Regionsschlüssel.",
      region: null,
      stichtag,
      daten: null,
    });
  }

  const kanonisch = Object.prototype.hasOwnProperty.call(REGION_BAUER, norm)
    ? norm
    : (Object.prototype.hasOwnProperty.call(REGION_ALIASE, norm) ? REGION_ALIASE[norm] : null);

  if (!kanonisch) {
    return tiefFrieren({
      ok: false,
      fehler: `Unbekannte Region „${region.trim()}“ (erwartet eine der ${AVR_REGIONEN.length} registrierten Regionen oder Aliase).`,
      region: null,
      stichtag,
      daten: null,
    });
  }

  const daten = REGION_BAUER[kanonisch](stichtag);
  const offeneDokumente = OFFENE_DOKUMENTE.filter((d) => d.region === kanonisch);

  return tiefFrieren({
    ok: true,
    fehler: null,
    region: kanonisch,
    stichtag,
    daten: {
      ...daten,
      offeneDokumente,
    },
  });
}

/**
 * Liefert alle offenen, unvollständigen, 404-fehlerhaften oder verlagsgeschützten
 * AVR-/ARK-Dokumente mit vollständigen 6-Feld-Dokumentmetadaten und `wert: null`.
 */
export function avrOffeneDokumente() {
  return OFFENE_DOKUMENTE;
}
