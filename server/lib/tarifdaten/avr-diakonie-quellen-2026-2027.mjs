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

/** Offener Wert (`wert: null`) mit Grund, Quellenverweis und optionaler gesetzlicher Referenznorm (strikt getrennt von `wert`). */
function offenerWert(einheit, grund, quellenObj = null, gesetzlicherReferenzwert = null) {
  return {
    wert: null,
    einheit,
    epistemischerStatus: "offen",
    gueltigAb: null,
    gueltigBis: null,
    hinweis: grund,
    quelle: quellenObj,
    ...(gesetzlicherReferenzwert ? { gesetzlicherReferenzwert } : {}),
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

const Q_AVRDD_ANLAGE8A_2025 = quelle({
  url: "https://www.arkdd.de/avr/avrdd_20260901.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "AVR.DD Anlage 8a — Regelungen für Ärztinnen und Ärzte (§ 1 Abs. 2 S. 4, § 3 Abs. 2 S. 2)",
  fundstelle: "Konsolidierte PDF-Ausgabe (240 S.), Anlage 8a S. 145–146 (Regelungen gültig ab 01.01.2025)",
  fassungStand: "2026-09-01",
  gueltigAb: "2025-01-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_8 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-ii-arbeitszeit/%C2%A7-8-ausgleich-fuer-sonderformen-der-arbeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 8 Ausgleich für Sonderformen der Arbeit",
  fundstelle: "Online-Textausgabe § 8 Abs. 1–3, 5–6 (Sitemap lastmod 2026-05-27)",
  fassungStand: "2026-05-27",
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

const Q_AVRDD_20250301 = quelle({
  url: "https://www.arkdd.de/avr/avrdd_20250301.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Deutschland (ARK.DD)",
  dokument: "AVR.DD — Gesamtfassung Stand 01.03.2025 (Vorgängertabelle Anlage 9)",
  fundstelle: "Anlage 9 (PDF S. 171 / Druckseite 170)",
  fassungStand: "2025-03-01",
  gueltigAb: "2025-03-01",
  gueltigBis: "2026-08-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKDH_DRS4_2025 = quelle({
  url: "https://www.ark-dh.de/system/files/dateien/beschluss_ark.dh_4-2025_entgelterhoehung_avr.hn__0.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH)",
  dokument: "ARK.DH-Beschluss Drs. 4/2025 — Arbeitsrechtsregelung zu Änderungen in Hessen und Nassau vom 19.05.2025",
  fundstelle: "Art. 1 Nr. 3, 9, Art. 2, S. 1–5 (Anlagen 2 & 2A, § 30 Abs. 5)",
  fassungStand: "2025-05-19",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-06-30",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKDH_DRS5_2025 = quelle({
  url: "https://www.ark-dh.de/system/files/dateien/beschluss_ark.dh_5-2025_aenderung_entgelterhoehung_jsz_avr.kw__3.pdf",
  herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH)",
  dokument: "ARK.DH-Beschluss Drs. 5/2025 — Arbeitsrechtsregelung zu Änderungen in Kurhessen-Waldeck vom 19.05.2025",
  fundstelle: "Art. 1 Nr. 5, 8, 9, Art. 2, S. 1–10 (Anlagen 2, 5, 8, 8a, 9, 10a)",
  fassungStand: "2025-05-19",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-06-30",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BATKF_ANL5_EKVW = quelle({
  url: "https://www.kirchenrecht-ekvw.de/document/6102",
  herausgeber: "Arbeitsrechtliche Kommission Rheinland-Westfalen-Lippe (ARK-RWL) / EKvW",
  dokument: "Anlage 5 zum BAT-KF — Bereitschaftsdienstentgelte (BDETab), Ordnungsnr. 1100-5",
  fundstelle: "Nr. 1–4 (Anlage 1, Anlage 2, KiTa SE, SuE SD; ARR vom 28.05.2025, gültig ab 01.05.2026)",
  fassungStand: "2025-05-28",
  gueltigAb: "2026-05-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BATKF_ANL6_EKVW = quelle({
  url: "https://www.kirchenrecht-ekvw.de/document/6103",
  herausgeber: "Arbeitsrechtliche Kommission Rheinland-Westfalen-Lippe (ARK-RWL) / EKvW",
  dokument: "Anlage 6 zum BAT-KF — TV-Ärzte-KF, Ordnungsnr. 1100-6",
  fundstelle: "§§ 5–9, 18, 25, 26, Anlage A (inkl. ARR vom 22.04.2026)",
  fassungStand: "2026-04-22",
  gueltigAb: "2026-02-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BATKF_KABL_2026_34 = quelle({
  url: "https://www.kirchenrecht-ekvw.de/kabl/61833.pdf",
  herausgeber: "Evangelische Kirche von Westfalen (EKvW) / ARK-RWL",
  dokument: "KABl. EKvW 2026 Teil I Ausgabe 5 Nr. 34 — ARR zur Änderung der Anlage 6 zum BAT-KF (TV-Ärzte-KF) vom 22.04.2026",
  fundstelle: "S. 78–80 (§§ 1–4; Änderungen ab 01.02.2026, 22.04.2026 und 01.01.2027)",
  fassungStand: "2026-04-22",
  gueltigAb: "2026-02-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_BADEN_59116 = quelle({
  url: "https://www.kirchenrecht-baden.de/erlaeuterung/59116.pdf",
  herausgeber: "Evangelische Landeskirche in Baden / Diakonisches Werk Baden",
  dokument: "Ergänzungstabelle zu § 15 AR-AVR (EG 1–4 Erfahrungsstufe 2)",
  fundstelle: "S. 1 (Tabellenstände 01.03.2026, 01.09.2026, 01.03.2027)",
  fassungStand: "2026-03-01",
  gueltigAb: "2026-03-01",
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_7 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-ii-arbeitszeit/%c2%a7-7-sonderformen-der-arbeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 7 Sonderformen der Arbeit",
  fundstelle: "Online-Textausgabe § 7 Abs. 5",
  fassungStand: null,
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_26 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-iv-urlaub-und-arbeitsbefreiung/%c2%a7-26-erholungsurlaub/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 26 Erholungsurlaub",
  fundstelle: "Online-Textausgabe § 26 Abs. 1 Satz 2 (Hinweis: 30 → 31 AT ab 01.01.2027)",
  fassungStand: null,
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_46_BTK = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/%c2%a7-46-bereitschaftsdienstentgelt-seite-89/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.2 Krankenhäuser (BT-K) § 46 Bereitschaftsdienstentgelt",
  fundstelle: "Online-Textausgabe § 46 Abs. 1, 3–6 (Sitemap lastmod 2020-11-18)",
  fassungStand: "2020-11-18",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_39 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/%c2%a7-39-in-kraft-treten-laufzeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 39 In-Kraft-Treten, Laufzeit",
  fundstelle: "Online-Textausgabe § 39 Abs. 4 Buchst. c (Anlagen A frühestens zum 31.03.2027 kündbar), Buchst. j (ab 01.01.2027)",
  fassungStand: "2026-05-29",
  gueltigAb: null,
  gueltigBis: "2027-03-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_ANLAGE_A_2025 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/anlage-a-vka-1-april-2025-bis-30-april-2026/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 Anlage A (VKA) 1. April 2025 bis 30. April 2026",
  fundstelle: "Online-Textausgabe Tabelle TVöD VKA EG 1–15 & 15 Ü (+3,0 % mind. 110 € ggü. Stand bis 31.03.2025; Sitemap lastmod 2026-05-27)",
  fassungStand: "2026-05-27",
  gueltigAb: "2025-04-01",
  gueltigBis: "2026-04-30",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_ANLAGE_A_2026 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/anlage-a-vka-ab-1-mai-2026/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 Anlage A (VKA) ab 1. Mai 2026",
  fundstelle: "Online-Textausgabe Tabelle TVöD VKA EG 1–15 & 15 Ü (+2,8 % linear ggü. 01.04.2025; Laufzeit § 39 Abs. 4 Buchst. c mind. bis 31.03.2027)",
  fassungStand: "2026-05-27",
  gueltigAb: "2026-05-01",
  gueltigBis: "2027-03-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_ANLAGE_G_BTK = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/erstes-buch-teil-3-2-anlage-g-zu-%c2%a7-46-abs-4-bt-k-bereitschaftsdienstentgelte-2021-2022/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.2 Anlage G zu § 46 Abs. 4 BT-K Bereitschaftsdienstentgelte 2025–2026",
  fundstelle: "Online-Textausgabe Abschnitte I–III (EG 1–15/2Ü/15Ü, Ärzte, Anlage E P 5–P 16; Hinweis: WP-Slug lautet noch 2021-2022; Sitemap lastmod 2026-05-27)",
  fassungStand: "2026-05-27",
  gueltigAb: "2025-04-01",
  gueltigBis: "2027-03-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_ANLAGE_G_BTB = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/erstes-buch-teil-3-3-anlage-g-zu-%c2%a7-46-abs-4-bt-b-bereitschaftsdienstentgelt-2021-2022/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.3 Anlage G zu § 46 Abs. 4 BT-B Bereitschaftsdienstentgelt 2025–2026",
  fundstelle: "Online-Textausgabe Abschnitte I–III (EG 1–15/15Ü, Anlage E P 5–P 16, Teil A Abschn. I Ziff. 2 / handwerklich ab 01.01.2026; Hinweis: WP-Slug lautet noch 2021-2022; Sitemap lastmod 2026-05-29)",
  fassungStand: "2026-05-29",
  gueltigAb: "2025-04-01",
  gueltigBis: "2027-03-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_45_BTB = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/%c2%a7-45-bereitschaftsdienst-und-rufbereitschaft-2/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.3 Pflege- und Betreuungseinrichtungen (BT-B) § 45 Bereitschaftsdienst und Rufbereitschaft",
  fundstelle: "Online-Textausgabe § 45 Abs. 1–4, 8, 10 (Sitemap lastmod 2019-03-07)",
  fassungStand: "2019-03-07",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_46_BTB = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/%c2%a7-46-bereitschaftsdienstentgelt/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.3 Pflege- und Betreuungseinrichtungen (BT-B) § 46 Bereitschaftsdienstentgelt",
  fundstelle: "Online-Textausgabe § 46 Abs. 1–6 (Sitemap lastmod 2020-11-18)",
  fassungStand: "2020-11-18",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_WUERTTEMBERG_49A_BTB = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/%c2%a7-49a-ausgleich-fuer-sonderformen-der-arbeit/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 3.3 (BT-B) § 49a Ausgleich für Sonderformen der Arbeit",
  fundstelle: "Online-Textausgabe § 49a Abs. 1–3 (Wechselschicht 250 € / 1,47 €/h, Dynamisierung nach 31.12.2026; Sitemap lastmod 2026-05-29)",
  fassungStand: "2026-05-29",
  gueltigAb: "2026-01-01",
  gueltigBis: "2026-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_ERG_6_8 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/ergaenzungsbestimmung-zu-den-%c2%a7%c2%a7-6-bis-8/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Ergänzungsbestimmung zu den §§ 6 bis 8 (kurzfristige Dienste an dienstfreien Tagen)",
  fundstelle: "Online-Textausgabe Sätze 1–8 (60 € bis 96 h Vorlauf; Sitemap lastmod 2022-10-24)",
  fassungStand: "2022-10-24",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_WUERTTEMBERG_27 = quelle({
  url: "https://www.xn--avr-wrttemberg-ksb.de/teil-2-bestimmungen-zum-tvoed-allgemeiner-teil/abschnitt-iv-urlaub-und-arbeitsbefreiung/%c2%a7-27-zusatzurlaub/",
  herausgeber: "AVR-Württemberg Textausgabe (Diakonisches Werk Württemberg / Otto Bauer)",
  dokument: "AVR-Württemberg (Erstes Buch) — Teil 2 § 27 Zusatzurlaub",
  fundstelle: "Online-Textausgabe § 27 Abs. 1–4 (Sitemap lastmod 2020-11-18)",
  fassungStand: "2020-11-18",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_KTD_AETV33 = quelle({
  url: "https://vkdn-nordkirche.de/assets/content/doc/tarifvertraege_ktd/KTD_2027%20%C3%84TV%2033.pdf",
  herausgeber: "Verband kirchlicher und diakonischer Dienstgeber in der Ev.-Luth. Kirche in Norddeutschland e. V. (VKDN)",
  dokument: "Kirchlicher Tarifvertrag Diakonie (KTD) i. d. F. des Änderungstarifvertrages Nr. 33 vom 24.06.2026",
  fundstelle: "Konsolidierte PDF-Ausgabe (110 S.), §§ 5–23, 32 sowie unverbindliche Stundenentgelttabellen gedr. S. 68–81 / PDF S. 74–87 (SHA-256: a27150b0a6b183595c7276c07e62dd2cd63d9a9d123171ae768e92cac9c0d13a)",
  fassungStand: "2026-06-24",
  gueltigAb: null,
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_VKDN_NL6_2026 = quelle({
  url: "https://vkdn-nordkirche.de/assets/content/doc/newsletter/Newsletter_6_2026.pdf",
  herausgeber: "Verband kirchlicher und diakonischer Dienstgeber in der Ev.-Luth. Kirche in Norddeutschland e. V. (VKDN)",
  dokument: "VKDN Newsletter 6-2026 vom 27.08.2026 inkl. Anlage 1 (ÄTV Nr. 33 vom 20.05.2026 / gez. 24.06.2026) und Anlage 2",
  fundstelle: "PDF (12 S.), S. 3, 7 (§ 1 Nr. 3: „30“ durch „31“) und S. 9 (SHA-256: 487890fcce9a07fe78beda3d81b62f0a47cd3813f8f7917710b80615fe0c3128)",
  fassungStand: "2026-08-27",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_TVDN_12 = quelle({
  url: "https://www.ddniedersachsen.de/assets/contract/tv-dn-i.d.f.d.-12.-atv_durchgeschrieben-2026_04-10.pdf",
  herausgeber: "Diakonischer Dienstgeberverband Niedersachsen e. V. (DDN)",
  dokument: "Tarifvertrag Diakonie Niedersachsen (TV DN) i. d. F. des 12. Änderungstarifvertrags vom 02.12.2025",
  fundstelle: "Konsolidierte PDF-Ausgabe (82 S.), §§ 8–18, 32, Teil B III–IV (S. 50–55), Teil C Anlage IV (SHA-256: ab42981c0ef82d2da0fc6a6104162c1c9501360993f6c2dc43ccb56230ee4c61)",
  fassungStand: "2025-12-02",
  gueltigAb: "2025-09-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_DDN_EINIGUNG_20251203 = quelle({
  url: "https://www.ddniedersachsen.de/news/tarifeinigung-zum-tarifvertrag-tv-dn-starker-tarifabschluss-sichert-wettbewerbsfaehigkeit-und-anerkennung-im-sozial-und-gesundheitswesen",
  herausgeber: "Diakonischer Dienstgeberverband Niedersachsen e. V. (DDN)",
  dokument: "DDN-Mitteilung vom 03.12.2025 — Tarifeinigung zum TV DN (12. ÄTV vom 02.12.2025)",
  fundstelle: "Online-Mitteilung (Eckpunkte: +2,8 % / 175 € ab 01.03.2026, +1,0 % ab 01.01.2027, +2,7 % ab 01.07.2027)",
  fassungStand: "2025-12-03",
  gueltigAb: "2026-01-01",
  gueltigBis: "2027-12-31",
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_AVR_BAYERN_2027 = quelle({
  url: "https://ark-bayern.de/download/avr-bayern-stand-21-05-2026/?wpdmdl=6703",
  herausgeber: "Diakonisches Werk Bayern / Arbeitsrechtliche Kommission Bayern (ARK Bayern)",
  dokument: "AVR – Bayern, Arbeitsvertragsrichtlinien des Diakonischen Werkes Bayern (Stand vom 01. Januar 2027 — korrigierte Fassung)",
  fundstelle: "Konsolidierte PDF-Ausgabe (218 S., PDF-1.6, SHA-256 00858df6c27fe8916d642dbdf3ba23047a657479082ead57fffa6445285c02db), §§ 16, 18, 19, 28, 29, 33, 36, 38, 39, 40, Anlage 3 (S. 70–72), Anlage 3a Ärzte (S. 73–74), Anlage 4 (S. 79–80), Anlage 11 (S. 133–139); WP-Download-Manager-Slug lautet noch avr-bayern-stand-21-05-2026",
  fassungStand: "2027-01-01",
  gueltigAb: null,
  gueltigBis: null,
  epistemischerStatus: "primaerquelle_verifiziert",
});

const Q_ARKBY_20250723 = quelle({
  url: "https://ark-bayern.de/2025/07/23/tarifrunde-2026/",
  herausgeber: "Arbeitsrechtliche Kommission der Ev.-Luth. Kirche in Bayern (ARK Bayern)",
  dokument: "ARK-Bayern-Pressemitteilung vom 23.07.2025 — Tarifrunde 2026 (Beschluss vom 22.07.2025)",
  fundstelle: "Online-Mitteilung (+3 % mind. 110 € ab 01.01.2026 bis 31.12.2026, EG 2–3 +150 €; Schichtzulage ab 01.03.2026: 50→100 €, Wechselschicht: 155→250 €; JSZ 85 %)",
  fassungStand: "2025-07-23",
  gueltigAb: "2026-01-01",
  gueltigBis: "2026-12-31",
  epistemischerStatus: "primaerquelle_teilweise",
});

const Q_ARKBY_20260717 = quelle({
  url: "https://ark-bayern.de/2026/07/17/gehaltserhoehung-diakonie-bayern/",
  herausgeber: "Arbeitsrechtliche Kommission der Ev.-Luth. Kirche in Bayern (ARK Bayern)",
  dokument: "ARK-Bayern-Pressemitteilung vom 17.07.2026 — Entgelterhöhung um 2,5 % ab 01.01.2027 (Beschluss vom 17.07.2026)",
  fundstelle: "Online-Mitteilung (+2,5 % linear 01.01.–31.12.2027; Azubis/Praktikanten/Duale Stud. +75 €/Mo.; Stufe 6 ab 01.07.2027, Stufe 4→5: 84→72 Mo., Stufe 5→6: 60 Mo.; Samstagszuschlag 5 % ab 01.01.2027)",
  fassungStand: "2026-07-17",
  gueltigAb: "2027-01-01",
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

/** AVR.DD Anlage 9 — gültig 2025-03-01 bis 2026-08-31 (avrdd_20250301.pdf S. 170). */
const AVRDD_ANLAGE9_20250301 = [
  { eg: 1, stundenentgelt: 14.56, ueberstundenZuschlag: 4.37, ueberstundenEntgeltAnlage8: 18.93, sonntagOderFeiertag: 5.10, feiertagAmSonntag: 7.28, nacht: 3.64, samstag: 2.18 },
  { eg: 2, stundenentgelt: 16.35, ueberstundenZuschlag: 4.91, ueberstundenEntgeltAnlage8: 21.26, sonntagOderFeiertag: 5.72, feiertagAmSonntag: 8.18, nacht: 4.09, samstag: 2.45 },
  { eg: 3, stundenentgelt: 18.13, ueberstundenZuschlag: 5.44, ueberstundenEntgeltAnlage8: 23.57, sonntagOderFeiertag: 6.35, feiertagAmSonntag: 9.07, nacht: 4.53, samstag: 2.72 },
  { eg: 4, stundenentgelt: 19.37, ueberstundenZuschlag: 4.84, ueberstundenEntgeltAnlage8: 24.21, sonntagOderFeiertag: 6.78, feiertagAmSonntag: 9.68, nacht: 4.84, samstag: 2.91 },
  { eg: 5, stundenentgelt: 20.92, ueberstundenZuschlag: 5.23, ueberstundenEntgeltAnlage8: 26.15, sonntagOderFeiertag: 7.32, feiertagAmSonntag: 10.46, nacht: 5.23, samstag: 3.14 },
  { eg: 6, stundenentgelt: 21.65, ueberstundenZuschlag: 5.41, ueberstundenEntgeltAnlage8: 27.06, sonntagOderFeiertag: 7.58, feiertagAmSonntag: 10.82, nacht: 5.41, samstag: 3.25 },
  { eg: 7, stundenentgelt: 24.17, ueberstundenZuschlag: 6.04, ueberstundenEntgeltAnlage8: 30.22, sonntagOderFeiertag: 8.46, feiertagAmSonntag: 12.09, nacht: 6.04, samstag: 3.63 },
  { eg: 8, stundenentgelt: 26.54, ueberstundenZuschlag: 5.31, ueberstundenEntgeltAnlage8: 31.85, sonntagOderFeiertag: 9.29, feiertagAmSonntag: 13.27, nacht: 6.64, samstag: 3.98 },
  { eg: 9, stundenentgelt: 29.01, ueberstundenZuschlag: 4.35, ueberstundenEntgeltAnlage8: 33.36, sonntagOderFeiertag: 10.15, feiertagAmSonntag: 14.50, nacht: 7.25, samstag: 4.35 },
  { eg: 10, stundenentgelt: 32.97, ueberstundenZuschlag: 4.95, ueberstundenEntgeltAnlage8: 37.91, sonntagOderFeiertag: 11.54, feiertagAmSonntag: 16.48, nacht: 8.24, samstag: 4.95 },
  { eg: 11, stundenentgelt: 37.44, ueberstundenZuschlag: 5.62, ueberstundenEntgeltAnlage8: 43.05, sonntagOderFeiertag: 13.10, feiertagAmSonntag: 18.72, nacht: 9.36, samstag: 5.62 },
  { eg: 12, stundenentgelt: 39.44, ueberstundenZuschlag: 5.92, ueberstundenEntgeltAnlage8: 45.36, sonntagOderFeiertag: 13.80, feiertagAmSonntag: 19.72, nacht: 9.86, samstag: 5.92 },
  { eg: 13, stundenentgelt: 44.57, ueberstundenZuschlag: 6.69, ueberstundenEntgeltAnlage8: 51.26, sonntagOderFeiertag: 15.60, feiertagAmSonntag: 22.29, nacht: 11.14, samstag: 6.69 },
];

/** AVR DWBO Anlage 9 (West & Ost identisch ab 01.01.2026) — AVR_DWBO_Stand_2026-09-07.pdf S. 205–207. */
const AVRDWBO_ANLAGE9_20260101 = [
  { eg: 1, stundenentgelt: 14.32, ueberstundenZuschlag: 4.30, ueberstundenEntgeltAnlage8: 18.62, sonntag: 5.73, feiertagAmSonntagUndVorfest: 8.59, feiertagUndVorfest: 6.44, nacht: 4.30 },
  { eg: 2, stundenentgelt: 14.77, ueberstundenZuschlag: 4.43, ueberstundenEntgeltAnlage8: 19.20, sonntag: 5.91, feiertagAmSonntagUndVorfest: 8.86, feiertagUndVorfest: 6.65, nacht: 4.43 },
  { eg: 3, stundenentgelt: 16.67, ueberstundenZuschlag: 5.00, ueberstundenEntgeltAnlage8: 21.67, sonntag: 6.67, feiertagAmSonntagUndVorfest: 10.00, feiertagUndVorfest: 7.50, nacht: 5.00 },
  { eg: 4, stundenentgelt: 17.98, ueberstundenZuschlag: 4.50, ueberstundenEntgeltAnlage8: 22.48, sonntag: 6.29, feiertagAmSonntagUndVorfest: 10.79, feiertagUndVorfest: 8.09, nacht: 5.39 },
  { eg: 5, stundenentgelt: 19.73, ueberstundenZuschlag: 4.93, ueberstundenEntgeltAnlage8: 24.66, sonntag: 6.91, feiertagAmSonntagUndVorfest: 11.84, feiertagUndVorfest: 8.88, nacht: 5.92 },
  { eg: 6, stundenentgelt: 20.50, ueberstundenZuschlag: 5.13, ueberstundenEntgeltAnlage8: 25.63, sonntag: 7.18, feiertagAmSonntagUndVorfest: 12.30, feiertagUndVorfest: 9.23, nacht: 6.15 },
  { eg: 7, stundenentgelt: 22.70, ueberstundenZuschlag: 5.68, ueberstundenEntgeltAnlage8: 28.38, sonntag: 7.95, feiertagAmSonntagUndVorfest: 13.62, feiertagUndVorfest: 10.22, nacht: 6.81 },
  { eg: 8, stundenentgelt: 25.05, ueberstundenZuschlag: 5.01, ueberstundenEntgeltAnlage8: 30.06, sonntag: 8.77, feiertagAmSonntagUndVorfest: 15.03, feiertagUndVorfest: 11.27, nacht: 7.52 },
  { eg: 9, stundenentgelt: 27.39, ueberstundenZuschlag: 4.11, ueberstundenEntgeltAnlage8: 31.50, sonntag: 9.59, feiertagAmSonntagUndVorfest: 16.43, feiertagUndVorfest: 12.33, nacht: 8.22 },
  { eg: 10, stundenentgelt: 31.17, ueberstundenZuschlag: 4.68, ueberstundenEntgeltAnlage8: 35.85, sonntag: 10.91, feiertagAmSonntagUndVorfest: 18.70, feiertagUndVorfest: 14.03, nacht: 9.35 },
  { eg: 11, stundenentgelt: 35.43, ueberstundenZuschlag: 5.31, ueberstundenEntgeltAnlage8: 40.74, sonntag: 12.40, feiertagAmSonntagUndVorfest: 21.26, feiertagUndVorfest: 15.94, nacht: 10.63 },
  { eg: 12, stundenentgelt: 37.35, ueberstundenZuschlag: 5.60, ueberstundenEntgeltAnlage8: 42.95, sonntag: 13.07, feiertagAmSonntagUndVorfest: 22.41, feiertagUndVorfest: 16.81, nacht: 11.21 },
  { eg: 13, stundenentgelt: 42.24, ueberstundenZuschlag: 6.34, ueberstundenEntgeltAnlage8: 48.58, sonntag: 14.78, feiertagAmSonntagUndVorfest: 25.34, feiertagUndVorfest: 19.01, nacht: 12.67 },
];

const AVRDWBO_ANLAGE9_20260701 = [
  { eg: 1, stundenentgelt: 14.94, ueberstundenZuschlag: 4.48, ueberstundenEntgeltAnlage8: 19.42, sonntag: 5.97, feiertagAmSonntagUndVorfest: 8.96, feiertagUndVorfest: 6.72, nacht: 4.48 },
  { eg: 2, stundenentgelt: 15.38, ueberstundenZuschlag: 4.61, ueberstundenEntgeltAnlage8: 19.99, sonntag: 6.15, feiertagAmSonntagUndVorfest: 9.23, feiertagUndVorfest: 6.92, nacht: 4.61 },
  { eg: 3, stundenentgelt: 17.28, ueberstundenZuschlag: 5.18, ueberstundenEntgeltAnlage8: 22.47, sonntag: 6.91, feiertagAmSonntagUndVorfest: 10.37, feiertagUndVorfest: 7.78, nacht: 5.18 },
  { eg: 4, stundenentgelt: 18.60, ueberstundenZuschlag: 4.65, ueberstundenEntgeltAnlage8: 23.24, sonntag: 6.51, feiertagAmSonntagUndVorfest: 11.16, feiertagUndVorfest: 8.37, nacht: 5.58 },
  { eg: 5, stundenentgelt: 20.34, ueberstundenZuschlag: 5.09, ueberstundenEntgeltAnlage8: 25.43, sonntag: 7.12, feiertagAmSonntagUndVorfest: 12.20, feiertagUndVorfest: 9.15, nacht: 6.10 },
  { eg: 6, stundenentgelt: 21.11, ueberstundenZuschlag: 5.28, ueberstundenEntgeltAnlage8: 26.39, sonntag: 7.39, feiertagAmSonntagUndVorfest: 12.67, feiertagUndVorfest: 9.50, nacht: 6.33 },
  { eg: 7, stundenentgelt: 23.31, ueberstundenZuschlag: 5.83, ueberstundenEntgeltAnlage8: 29.14, sonntag: 8.16, feiertagAmSonntagUndVorfest: 13.99, feiertagUndVorfest: 10.49, nacht: 6.99 },
  { eg: 8, stundenentgelt: 25.66, ueberstundenZuschlag: 5.13, ueberstundenEntgeltAnlage8: 30.79, sonntag: 8.98, feiertagAmSonntagUndVorfest: 15.39, feiertagUndVorfest: 11.55, nacht: 7.70 },
  { eg: 9, stundenentgelt: 28.01, ueberstundenZuschlag: 4.20, ueberstundenEntgeltAnlage8: 32.21, sonntag: 9.80, feiertagAmSonntagUndVorfest: 16.80, feiertagUndVorfest: 12.60, nacht: 8.40 },
  { eg: 10, stundenentgelt: 31.78, ueberstundenZuschlag: 4.77, ueberstundenEntgeltAnlage8: 36.55, sonntag: 11.12, feiertagAmSonntagUndVorfest: 19.07, feiertagUndVorfest: 14.30, nacht: 9.54 },
  { eg: 11, stundenentgelt: 36.05, ueberstundenZuschlag: 5.41, ueberstundenEntgeltAnlage8: 41.45, sonntag: 12.62, feiertagAmSonntagUndVorfest: 21.63, feiertagUndVorfest: 16.22, nacht: 10.81 },
  { eg: 12, stundenentgelt: 37.96, ueberstundenZuschlag: 5.69, ueberstundenEntgeltAnlage8: 43.65, sonntag: 13.29, feiertagAmSonntagUndVorfest: 22.78, feiertagUndVorfest: 17.08, nacht: 11.39 },
  { eg: 13, stundenentgelt: 42.85, ueberstundenZuschlag: 6.43, ueberstundenEntgeltAnlage8: 49.28, sonntag: 15.00, feiertagAmSonntagUndVorfest: 25.71, feiertagUndVorfest: 19.28, nacht: 12.86 },
];

const AVRDWBO_ANLAGE9_20270101 = [
  { eg: 1, stundenentgelt: 15.61, ueberstundenZuschlag: 4.68, ueberstundenEntgeltAnlage8: 20.29, sonntag: 6.24, feiertagAmSonntagUndVorfest: 9.36, feiertagUndVorfest: 7.02, nacht: 4.68 },
  { eg: 2, stundenentgelt: 16.07, ueberstundenZuschlag: 4.82, ueberstundenEntgeltAnlage8: 20.89, sonntag: 6.43, feiertagAmSonntagUndVorfest: 9.64, feiertagUndVorfest: 7.23, nacht: 4.82 },
  { eg: 3, stundenentgelt: 18.06, ueberstundenZuschlag: 5.42, ueberstundenEntgeltAnlage8: 23.48, sonntag: 7.22, feiertagAmSonntagUndVorfest: 10.84, feiertagUndVorfest: 8.13, nacht: 5.42 },
  { eg: 4, stundenentgelt: 19.43, ueberstundenZuschlag: 4.86, ueberstundenEntgeltAnlage8: 24.29, sonntag: 6.80, feiertagAmSonntagUndVorfest: 11.66, feiertagUndVorfest: 8.74, nacht: 5.83 },
  { eg: 5, stundenentgelt: 21.76, ueberstundenZuschlag: 5.44, ueberstundenEntgeltAnlage8: 27.20, sonntag: 7.62, feiertagAmSonntagUndVorfest: 13.06, feiertagUndVorfest: 9.79, nacht: 6.53 },
  { eg: 6, stundenentgelt: 22.58, ueberstundenZuschlag: 5.65, ueberstundenEntgeltAnlage8: 28.23, sonntag: 7.90, feiertagAmSonntagUndVorfest: 13.55, feiertagUndVorfest: 10.16, nacht: 6.77 },
  { eg: 7, stundenentgelt: 24.94, ueberstundenZuschlag: 6.23, ueberstundenEntgeltAnlage8: 31.17, sonntag: 8.73, feiertagAmSonntagUndVorfest: 14.96, feiertagUndVorfest: 11.22, nacht: 7.48 },
  { eg: 8, stundenentgelt: 27.45, ueberstundenZuschlag: 5.49, ueberstundenEntgeltAnlage8: 32.94, sonntag: 9.61, feiertagAmSonntagUndVorfest: 16.47, feiertagUndVorfest: 12.35, nacht: 8.23 },
  { eg: 9, stundenentgelt: 29.96, ueberstundenZuschlag: 4.49, ueberstundenEntgeltAnlage8: 34.45, sonntag: 10.49, feiertagAmSonntagUndVorfest: 17.98, feiertagUndVorfest: 13.48, nacht: 8.99 },
  { eg: 10, stundenentgelt: 34.00, ueberstundenZuschlag: 5.10, ueberstundenEntgeltAnlage8: 39.10, sonntag: 11.90, feiertagAmSonntagUndVorfest: 20.40, feiertagUndVorfest: 15.30, nacht: 10.20 },
  { eg: 11, stundenentgelt: 38.56, ueberstundenZuschlag: 5.78, ueberstundenEntgeltAnlage8: 44.34, sonntag: 13.50, feiertagAmSonntagUndVorfest: 23.14, feiertagUndVorfest: 17.35, nacht: 11.57 },
  { eg: 12, stundenentgelt: 40.61, ueberstundenZuschlag: 6.09, ueberstundenEntgeltAnlage8: 46.70, sonntag: 14.21, feiertagAmSonntagUndVorfest: 24.36, feiertagUndVorfest: 18.27, nacht: 12.18 },
  { eg: 13, stundenentgelt: 45.84, ueberstundenZuschlag: 6.88, ueberstundenEntgeltAnlage8: 52.72, sonntag: 16.04, feiertagAmSonntagUndVorfest: 27.50, feiertagUndVorfest: 20.63, nacht: 13.75 },
];

/** BAT-KF Anlage 5 — Bereitschaftsdienstentgelte ab 01.05.2026 (kirchenrecht-ekvw.de/document/6102). */
const BATKF_ANLAGE5_20260501 = {
  anlage1: { "15Ü": 45.53, "15": 39.97, "14": 36.75, "13": 35.07, "12": 33.31, "11": 30.35, "10": 27.98, "9": 26.39, "8": 25.12, "7": 24.12, "6": 23.02, "5": 22.09, "4": 21.09, "3": 20.21, "2Ü": 19.39, "2": 18.87, "1b": 19.03, "1a": 15.38, "1": 15.37 },
  anlage2: { "12a": 35.25, "11b": 32.95, "11a": 31.14, "10a": 29.13, "9d": 28.07, "9c": 27.09, "9b": 25.86, "9a": 25.45, "8a": 24.27, "7a": 23.33, "4a": 21.58, "3a": 20.00, "2a": 19.01 },
  kitaSE: { SE18: 35.31, SE17: 32.52, SE16: 31.61, SE15: 30.02, SE14: 29.91, SE13: 29.28, SE12: 29.20, SE11: 28.83, SE10: 27.41, SE9: 26.71, SE8b: 26.71, SE8a: 24.85, SE7: 24.16, SE6: 23.84, SE5: 23.04, SE4: 22.43, SE3: 21.45, SE2: 18.47 },
  sueSD: { SD18: 35.59, SD17: 32.80, SD16: 31.32, SD15: 30.58, SD14: 29.73, SD13: 29.18, SD12: 29.11, SD11: 28.59, SD10: 26.77, SD9: 25.92, SD8b: 25.50, SD8a: 24.86, SD7: 24.56, SD6: 23.84, SD5: 23.30, SD4: 22.89, SD3: 21.35, SD2: 18.65 },
};

/** BAT-KF Anlage 6 (TV-Ärzte-KF) Anlage A — gültig ab 01.02.2026 bis mind. 31.07.2027 (KABl. EKvW 2026 I Nr. 34 S. 78). */
const BATKF_TVAERZTE_ANLAGE_A_20260201 = [
  { eg: "Ä 1", stufen: [5885, 6205, 6430, 6820, 7290, 7475] },
  { eg: "Ä 2", stufen: [7680, 8295, 8860, 9175, 9490, 9690] },
  { eg: "Ä 3", stufen: [9575, 10135, 10925, 11125] },
  { eg: "Ä 4", stufen: [11265, 12065, 12685, 12885] },
];

/** AR-AVR Baden — Ergänzungstabelle zu § 15 Abs. 4a AR-AVR (EG 1–4, kirchenrecht-baden.de/erlaeuterung/59116.pdf). */
const BADEN_ERGAENZUNGSTABELLE_15 = {
  "2026-03-01": [
    { eg: 1, einarbeitungsstufe: null, basisstufe: 2374.05, erfahrungsstufe1: 2473.43, erfahrungsstufe2: 2522.90 },
    { eg: 2, einarbeitungsstufe: null, basisstufe: 2666.23, erfahrungsstufe1: 2780.27, erfahrungsstufe2: 2835.87 },
    { eg: 3, einarbeitungsstufe: 2825.21, basisstufe: 2956.33, erfahrungsstufe1: 3087.44, erfahrungsstufe2: 3149.19 },
    { eg: 4, einarbeitungsstufe: 3016.72, basisstufe: 3157.91, erfahrungsstufe1: 3299.09, erfahrungsstufe2: 3365.07 },
  ],
  "2026-09-01": [
    { eg: 1, einarbeitungsstufe: null, basisstufe: 2501.19, erfahrungsstufe1: 2577.49, erfahrungsstufe2: 2629.04 },
    { eg: 2, einarbeitungsstufe: null, basisstufe: 2746.22, erfahrungsstufe1: 2863.68, erfahrungsstufe2: 2920.95 },
    { eg: 3, einarbeitungsstufe: 2909.97, basisstufe: 3045.02, erfahrungsstufe1: 3180.06, erfahrungsstufe2: 3243.66 },
    { eg: 4, einarbeitungsstufe: 3107.22, basisstufe: 3252.65, erfahrungsstufe1: 3398.06, erfahrungsstufe2: 3466.02 },
  ],
  "2027-03-01": [
    { eg: 1, einarbeitungsstufe: null, basisstufe: 2501.19, erfahrungsstufe1: 2577.49, erfahrungsstufe2: 2680.59 },
    { eg: 2, einarbeitungsstufe: null, basisstufe: 2746.22, erfahrungsstufe1: 2863.68, erfahrungsstufe2: 2978.23 },
    { eg: 3, einarbeitungsstufe: 2909.97, basisstufe: 3045.02, erfahrungsstufe1: 3180.06, erfahrungsstufe2: 3307.26 },
    { eg: 4, einarbeitungsstufe: 3107.22, basisstufe: 3252.65, erfahrungsstufe1: 3398.06, erfahrungsstufe2: 3533.98 },
  ],
};

/** AVR.KW Anlage 2 — Grundentgelte ab 01.01.2026 bis mind. 30.06.2027 (ARK.DH Drs. 5/2025 S. 6). */
const AVRKW_ANLAGE2_20260101 = [
  { eg: 1, einarbeitungsstufe: null, basisstufe: 2452.25, erfahrungsstufe1: 2452.25, erfahrungsstufe2: null },
  { eg: 2, einarbeitungsstufe: null, basisstufe: 2643.88, erfahrungsstufe1: 2765.08, erfahrungsstufe2: null },
  { eg: 3, einarbeitungsstufe: 2811.85, basisstufe: 2948.28, erfahrungsstufe1: 3084.73, erfahrungsstufe2: null },
  { eg: 4, einarbeitungsstufe: 3011.15, basisstufe: 3158.10, erfahrungsstufe1: 3305.04, erfahrungsstufe2: null },
  { eg: 5, einarbeitungsstufe: 3261.42, basisstufe: 3421.53, erfahrungsstufe1: 3581.61, erfahrungsstufe2: 3763.68 },
  { eg: 6, einarbeitungsstufe: 3378.25, basisstufe: 3544.52, erfahrungsstufe1: 3710.80, erfahrungsstufe2: 3898.97 },
  { eg: 7, einarbeitungsstufe: 3712.47, basisstufe: 3896.29, erfahrungsstufe1: 4080.15, erfahrungsstufe2: 4285.92 },
  { eg: 8, einarbeitungsstufe: 4064.62, basisstufe: 4266.97, erfahrungsstufe1: 4469.36, erfahrungsstufe2: 4693.67 },
  { eg: 9, einarbeitungsstufe: 4421.26, basisstufe: 4642.37, erfahrungsstufe1: 4863.54, erfahrungsstufe2: 5106.61 },
  { eg: 10, einarbeitungsstufe: 4995.20, basisstufe: 5246.52, erfahrungsstufe1: 5497.89, erfahrungsstufe2: 5771.17 },
  { eg: 11, einarbeitungsstufe: 5642.54, basisstufe: 5927.96, erfahrungsstufe1: 6213.40, erfahrungsstufe2: 6520.76 },
  { eg: 12, einarbeitungsstufe: 5933.23, basisstufe: 6233.97, erfahrungsstufe1: 6534.70, erfahrungsstufe2: 6857.37 },
  { eg: 13, einarbeitungsstufe: 6676.52, basisstufe: 7016.34, erfahrungsstufe1: 7356.19, erfahrungsstufe2: 7717.97 },
];

/** AVR.HN Anlage 2 & 2A — gültig ab 01.01.2026 bis mind. 30.06.2027 (ARK.DH Drs. 4/2025 S. 4–5 & document/40276). */
const AVRHN_ANLAGE2_20260101 = [
  { eg: "E 1", stufe1: 2524, stufe2: 2524, stufe3: 2524, stufe4: 2524, stufe5: 2524, stufe5MitLz: 2776.40 },
  { eg: "E 2", stufe1: 2633, stufe2: 2633, stufe3: 2633, stufe4: 2668, stufe5: 2696, stufe5MitLz: 2959.30 },
  { eg: "E 3", stufe1: 2816, stufe2: 2893, stufe3: 2973, stufe4: 3051, stufe5: 3132, stufe5MitLz: 3413.60 },
  { eg: "E 4", stufe1: 2961, stufe2: 3057, stufe3: 3154, stufe4: 3253, stufe5: 3353, stufe5MitLz: 3649.10 },
  { eg: "E 5", stufe1: 3099, stufe2: 3233, stufe3: 3366, stufe4: 3502, stufe5: 3634, stufe5MitLz: 3943.90 },
  { eg: "E 6", stufe1: 3467, stufe2: 3467, stufe3: 3645, stufe4: 3822, stufe5: 3999, stufe5MitLz: 4345.70 },
  { eg: "E 7", stufe1: 3629, stufe2: 3629, stufe3: 3847, stufe4: 4067, stufe5: 4286, stufe5MitLz: 4648.90 },
  { eg: "E 8", stufe1: 3993, stufe2: 3993, stufe3: 4217, stufe4: 4437, stufe5: 4660, stufe5MitLz: 5059.30 },
  { eg: "E 9", stufe1: 4373, stufe2: 4373, stufe3: 4628, stufe4: 4884, stufe5: 5139, stufe5MitLz: 5576.30 },
  { eg: "E 10", stufe1: 4772, stufe2: 4772, stufe3: 5125, stufe4: 5477, stufe5: 5824, stufe5MitLz: 6301.20 },
  { eg: "E 11", stufe1: 5235, stufe2: 5235, stufe3: 5582, stufe4: 5928, stufe5: 6270, stufe5MitLz: 6793.50 },
  { eg: "E 12", stufe1: 5691, stufe2: 5691, stufe3: 6099, stufe4: 6505, stufe5: 6906, stufe5MitLz: 7475.10 },
  { eg: "E 13", stufe1: 6142, stufe2: 6142, stufe3: 6635, stufe4: 7126, stufe5: 7618, stufe5MitLz: 8232.20 },
  { eg: "E 14", stufe1: 6675, stufe2: 6675, stufe3: 7186, stufe4: 7693, stufe5: 8200, stufe5MitLz: 8867.50 },
];

const AVRHN_ANLAGE2A_20260101 = [
  { eg: "A 1", stufen: [6146, 6590, 7027, 7468] },
  { eg: "A 2", stufen: [7708, 8240, 8771, 9470] },
  { eg: "A 3", stufen: [9696, 9852, 10003] },
  { eg: "A 4", stufen: [10772] },
];

const AVRHN_AERZTE_STUNDENENTGELT_20260101 = {
  "A 1": 35.11,
  "A 2": 44.18,
  "A 3": 44.18,
  "A 4": 47.64,
};

/** AVR-Bayern Anlage 3 — gültig ab 2026-01-01 (PDF Stand 01.01.2027 S. 70, Beschluss 22.07.2025; E 01 entfällt). */
const AVR_BAYERN_ANLAGE3_20260101 = [
  { eg: "E 02", monatsentgelt: [null, null, null, 2611.91, 2665.76, 2719.60], stundenentgelt: [null, null, null, 15.02, 15.33, 15.64] },
  { eg: "E 03", monatsentgelt: [null, null, 2669.12, 2785.05, 2843.02, 2901.02], stundenentgelt: [null, null, 15.35, 16.01, 16.35, 16.68] },
  { eg: "E 04", monatsentgelt: [null, 2854.06, 2976.58, 3101.99, 3164.70, 3227.41], stundenentgelt: [null, 16.41, 17.11, 17.84, 18.20, 18.56] },
  { eg: "E 05", monatsentgelt: [null, 3057.69, 3193.98, 3330.26, 3398.37, 3466.51], stundenentgelt: [null, 17.58, 18.36, 19.15, 19.54, 19.93] },
  { eg: "E 06", monatsentgelt: [3220.91, 3295.30, 3444.10, 3592.88, 3667.27, 3741.66], stundenentgelt: [18.52, 18.95, 19.80, 20.66, 21.09, 21.51] },
  { eg: "E 07", monatsentgelt: [3487.58, 3569.19, 3732.38, 3899.14, 3983.20, 4067.24], stundenentgelt: [20.05, 20.52, 21.46, 22.42, 22.90, 23.39] },
  { eg: "E 08", monatsentgelt: [3796.15, 3888.77, 4074.01, 4259.26, 4351.88, 4444.51], stundenentgelt: [21.83, 22.36, 23.42, 24.49, 25.02, 25.55] },
  { eg: "E 09", monatsentgelt: [4163.40, 4265.95, 4471.03, 4676.15, 4778.70, 4881.23], stundenentgelt: [23.94, 24.53, 25.71, 26.89, 27.48, 28.07] },
  { eg: "E 10", monatsentgelt: [4596.21, 4710.46, 4938.95, 5167.84, 5284.36, 5400.89], stundenentgelt: [26.43, 27.08, 28.40, 29.71, 30.38, 31.05] },
  { eg: "E 11", monatsentgelt: [5103.46, 5233.11, 5494.12, 5755.16, 5885.68, 6016.18], stundenentgelt: [29.34, 30.09, 31.59, 33.09, 33.84, 34.59] },
  { eg: "E 12", monatsentgelt: [5679.62, 5825.70, 6117.95, 6410.16, 6556.28, 6702.37], stundenentgelt: [32.66, 33.50, 35.18, 36.86, 37.70, 38.54] },
  { eg: "E 13", monatsentgelt: [6382.40, 6547.49, 6877.69, 7207.91, 7373.01, 7538.11], stundenentgelt: [36.70, 37.65, 39.55, 41.44, 42.39, 43.34] },
  { eg: "E 14", monatsentgelt: [7207.09, 7394.48, 7769.24, 8144.03, 8331.44, 8518.83], stundenentgelt: [41.44, 42.52, 44.67, 46.83, 47.90, 48.98] },
];

/** AVR-Bayern Anlage 3 — gültig ab 2027-01-01 (+2,5 % linear; identische Beträge ab 01.07.2027 mit Stufe 6; PDF S. 71–72, Beschluss 17.07.2026). */
const AVR_BAYERN_ANLAGE3_20270101 = [
  { eg: "E 02", monatsentgelt: [null, null, null, 2677.21, 2732.40, 2787.59], stundenentgelt: [null, null, null, 15.39, 15.71, 16.03] },
  { eg: "E 03", monatsentgelt: [null, null, 2735.85, 2854.68, 2914.10, 2973.55], stundenentgelt: [null, null, 15.73, 16.41, 16.76, 17.10] },
  { eg: "E 04", monatsentgelt: [null, 2925.41, 3050.99, 3179.54, 3243.82, 3308.10], stundenentgelt: [null, 16.82, 17.54, 18.28, 18.65, 19.02] },
  { eg: "E 05", monatsentgelt: [null, 3134.13, 3273.83, 3413.52, 3483.33, 3553.17], stundenentgelt: [null, 18.02, 18.82, 19.63, 20.03, 20.43] },
  { eg: "E 06", monatsentgelt: [3301.43, 3377.68, 3530.20, 3682.70, 3758.95, 3835.20], stundenentgelt: [18.98, 19.42, 20.30, 21.17, 21.61, 22.05] },
  { eg: "E 07", monatsentgelt: [3574.77, 3658.42, 3825.69, 3996.62, 4082.78, 4168.92], stundenentgelt: [20.55, 21.04, 22.00, 22.98, 23.48, 23.97] },
  { eg: "E 08", monatsentgelt: [3891.05, 3985.99, 4175.86, 4365.74, 4460.68, 4555.62], stundenentgelt: [22.37, 22.92, 24.01, 25.10, 25.65, 26.19] },
  { eg: "E 09", monatsentgelt: [4267.49, 4372.60, 4582.81, 4793.05, 4898.17, 5003.26], stundenentgelt: [24.54, 25.14, 26.35, 27.56, 28.16, 28.77] },
  { eg: "E 10", monatsentgelt: [4711.12, 4828.22, 5062.42, 5297.04, 5416.47, 5535.91], stundenentgelt: [27.09, 27.76, 29.11, 30.46, 31.14, 31.83] },
  { eg: "E 11", monatsentgelt: [5231.05, 5363.94, 5631.47, 5899.04, 6032.82, 6166.58], stundenentgelt: [30.08, 30.84, 32.38, 33.92, 34.69, 35.46] },
  { eg: "E 12", monatsentgelt: [5821.61, 5971.34, 6270.90, 6570.41, 6720.19, 6869.93], stundenentgelt: [33.47, 34.33, 36.06, 37.78, 38.64, 39.50] },
  { eg: "E 13", monatsentgelt: [6541.96, 6711.18, 7049.63, 7388.11, 7557.34, 7726.56], stundenentgelt: [37.61, 38.59, 40.53, 42.48, 43.45, 44.43] },
  { eg: "E 14", monatsentgelt: [7387.27, 7579.34, 7963.47, 8347.63, 8539.73, 8731.80], stundenentgelt: [42.48, 43.58, 45.79, 48.00, 49.10, 50.21] },
];

/** AVR-Bayern Anlage 3a Ärzte — gültig ab 2025-08-01 bis 2026-05-31 (PDF Stand 01.01.2027 S. 74, Beschluss 25.02.2025). */
const AVR_BAYERN_ANLAGE3A_AERZTE_20250801 = [
  { eg: "I", monatsentgelt: [5609.85, 5927.86, 6154.97, 6548.61, 7018.01, 7211.07], stundenentgelt: [32.26, 34.08, 35.39, 37.65, 40.35, 41.46] },
  { eg: "II", monatsentgelt: [7404.11, 8024.90, 8570.00, 8887.98, 9198.36, 9508.74], stundenentgelt: [42.57, 46.14, 49.28, 51.10, 52.89, 54.67] },
  { eg: "III", monatsentgelt: [9274.08, 9819.15, 10598.97, null, null, null], stundenentgelt: [53.32, 56.46, 60.94, null, null, null] },
  { eg: "IV", monatsentgelt: [10909.31, 11689.17, null, null, null, null], stundenentgelt: [62.73, 67.21, null, null, null, null] },
];

/** AVR-Bayern Anlage 3a Ärzte — gültig ab 2026-06-01 (PDF Stand 01.01.2027 S. 74, Beschluss 25.02.2025; II St. 6 wörtlich 9.698,61 € im PDF). */
const AVR_BAYERN_ANLAGE3A_AERZTE_20260601 = [
  { eg: "I", monatsentgelt: [5722.05, 6046.42, 6278.07, 6679.58, 7158.37, 7355.29], stundenentgelt: [32.90, 34.77, 36.10, 38.41, 41.16, 42.29] },
  { eg: "II", monatsentgelt: [7552.19, 8185.40, 8741.40, 9065.74, 9382.33, 9698.61], stundenentgelt: [43.42, 47.06, 50.26, 52.13, 53.95, 55.76] },
  { eg: "III", monatsentgelt: [9459.56, 10015.53, 10810.95, null, null, null], stundenentgelt: [54.39, 57.59, 62.16, null, null, null] },
  { eg: "IV", monatsentgelt: [11127.50, 11922.95, null, null, null, null], stundenentgelt: [63.98, 68.55, null, null, null, null] },
];

/** AVR-Bayern Anlage 4 (Kinder- und Jugendhilfe, § 78f SGB VIII) — gültig ab 2026-01-01 bis 2026-12-31 (PDF Stand 01.01.2027 S. 79, Beschluss 22.07.2025). */
const AVR_BAYERN_ANLAGE4_20260101 = [
  { eg: "E 8", monatsentgelt: [3624.58, 3710.01, 4074.01, 4378.84, 4474.23], stundenentgelt: [20.84, 21.33, 23.42, 25.18, 25.73] },
  { eg: "E 9", monatsentgelt: [3968.92, 4066.29, 4471.03, 4808.22, 4913.85], stundenentgelt: [22.82, 23.38, 25.71, 27.65, 28.25] },
  { eg: "E 10", monatsentgelt: [4380.08, 4488.61, 4938.95, 5314.67, 5434.68], stundenentgelt: [25.18, 25.81, 28.40, 30.56, 31.25] },
  { eg: "E 11", monatsentgelt: [4861.96, 4985.13, 5494.12, 5919.61, 6054.04], stundenentgelt: [27.96, 28.66, 31.59, 34.04, 34.81] },
];

/** AVR-Bayern Anlage 4 — gültig ab 2027-01-01 bis 2027-06-30 (+2,5 % linear; PDF S. 80, Beschluss 17.07.2026; E 10 St. 5 wörtlich 5.570,24 € im PDF). */
const AVR_BAYERN_ANLAGE4_20270101 = [
  { eg: "E 8", monatsentgelt: [3715.19, 3802.76, 4175.86, 4488.31, 4586.09], stundenentgelt: [21.36, 21.86, 24.01, 25.81, 26.37] },
  { eg: "E 9", monatsentgelt: [4068.14, 4167.95, 4582.81, 4928.43, 5036.70], stundenentgelt: [23.39, 23.96, 26.35, 28.34, 28.96] },
  { eg: "E 10", monatsentgelt: [4489.58, 4600.83, 5062.42, 5447.54, 5570.24], stundenentgelt: [25.81, 26.45, 29.11, 31.32, 32.03] },
  { eg: "E 11", monatsentgelt: [4983.51, 5109.76, 5631.47, 6067.60, 6205.39], stundenentgelt: [28.65, 29.38, 32.38, 34.89, 35.68] },
];

/** AVR-Bayern Anlage 4 — gültig ab 2027-07-01 bis 2027-12-31 (Stufe 6 neu, Laufzeiten 72/60 Mo.; PDF S. 80, Beschluss 17.07.2026; E 10 St. 5 = 5.570,55 €). */
const AVR_BAYERN_ANLAGE4_20270701 = [
  { eg: "E 8", monatsentgelt: [3715.19, 3802.76, 4175.86, 4488.31, 4586.09, 4691.57], stundenentgelt: [21.36, 21.86, 24.01, 25.81, 26.37, 26.98] },
  { eg: "E 9", monatsentgelt: [4068.14, 4167.95, 4582.81, 4928.43, 5036.70, 5152.54], stundenentgelt: [23.39, 23.96, 26.35, 28.34, 28.96, 29.63] },
  { eg: "E 10", monatsentgelt: [4489.58, 4600.83, 5062.42, 5447.54, 5570.55, 5698.36], stundenentgelt: [25.81, 26.45, 29.11, 31.32, 32.03, 32.76] },
  { eg: "E 11", monatsentgelt: [4983.51, 5109.76, 5631.47, 6067.60, 6205.39, 6348.11], stundenentgelt: [28.65, 29.38, 32.38, 34.89, 35.68, 36.50] },
];

/* ==========================================================================
   OFFENE / NICHT ÖFFENTLICHE / 404-DOKUMENTE (EXAKT 6-FELD-METADATEN + null)
   ========================================================================== */

const OFFENE_DOKUMENTE = tiefFrieren([
  {
    // 6-Feld-Dokumentmetadaten:
    dokument: "AVR-Bayern — Anlage 3a Ärzte (künftige Folgetabelle nach Stand 01.06.2026), Samstagszuschlag-Vorwert vor 01.01.2027 & Folgerunde ab 01.01.2028",
    herausgeber: "Diakonisches Werk Bayern / Arbeitsrechtliche Kommission Bayern (ARK Bayern)",
    url: "https://ark-bayern.de/download/avr-bayern-stand-21-05-2026/?wpdmdl=6703",
    fassungStand: "2027-01-01",
    gueltigAb: null,
    gueltigBis: null,
    // Klassifizierung:
    region: "avr-bayern",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "oeffentlich_recherchierbar",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "§§ 16, 18, 19, 28, 29, 33, 36, 38, 39, 40, Anlage 3 (01.01.2026, 01.01.2027, 01.07.2027), Anlage 3a Ärzte (01.08.2025, 01.06.2026; PDF S. 74), Anlage 4 Kinder- und Jugendhilfe (01.01.2026, 01.01.2027, 01.07.2027; PDF S. 79–80) und Anlage 11 sind aus der offiziellen korrigierten PDF-Ausgabe Stand 01.01.2027 (218 S., SHA-256 00858df6c27fe8916d642dbdf3ba23047a657479082ead57fffa6445285c02db; WP-Download-Manager-Slug lautet noch avr-bayern-stand-21-05-2026) eingelesen. Offen bleiben ausschließlich eine künftige Folgetabelle zu Anlage 3a Ärzte nach Stand 01.06.2026, § 39 Buchst. e Vorwert vor 01.01.2027 sowie die künftige Entgeltrunde ab 01.01.2028 (oeffentlich_recherchierbar / T7-Wiedervorlage).",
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
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Öffentlich direkt verifiziert ist die Pressemitteilung vom 30.06.2025 (+3,0 % mind. 100 € ab 01.01.2026, +2,8 % ab 01.01.2027); die offizielle Mitteilung vom 07.06.2024 (https://www.diakonie-mitteldeutschland.de/deutliche-tarifverbesserungen-fuer-diakonie-mitarbeitende-beschlossen/) nennt zudem ab 01.01.2025 eine Erhöhung von 30 auf 31 Urlaubstage (ohne Abdruck von § 28a / 5-Tage-Woche / Zusatzurlaub). Konsolidierter AVR-Text unterliegt Verlagsurheberrecht (Hüthig Jehle Rehm GmbH) und ist nicht frei abrufbar.",
  },
  {
    dokument: "AVR.HN (Hessen und Nassau) — Folge-Entgelttabellen ab 01.07.2027 & Drs. 19/2026 Pflege (Anlagen 1B/2B P3–P12)",
    herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH) / EKHN",
    url: "https://www.ark-dh.de/system/files/dateien/drs.19-26_aenderungen_avr.hn_pflege_0.pdf",
    fassungStand: "2026-12-07",
    gueltigAb: "2027-07-01",
    gueltigBis: null,
    region: "avr-hn-hessen",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Anlagen 2 & 2A (01.01.2026 bis mind. 30.06.2027) sowie § 30 Abs. 5 (Drs. 4/2025) sind vollständig verifiziert; Drs. 19/2026 (Anlage 1B/2B Pflege P3–P12) tritt erst mit der nächsten Entgelterhöhung, frühestens zum 01.07.2027, in Kraft.",
  },
  {
    dokument: "AVR.KW (Kurhessen-Waldeck) — Folge-Entgelttabellen (Anlagen 2, 5, 8a, 9, 10a) nach Mindestlaufzeit 30.06.2027",
    herausgeber: "Arbeitsrechtliche Kommission der Diakonie Hessen (ARK.DH)",
    url: "https://www.ark-dh.de/aktuelle-beschluesse",
    fassungStand: null,
    gueltigAb: "2027-07-01",
    gueltigBis: null,
    region: "avr-kw-hessen",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Anlagen 2, 5, 8a, 9 und 10a (Drs. 5/2025, +4,0 % ab 01.01.2026 bis mind. 30.06.2027) sind verifiziert; Folgebeschlüsse nach 30.06.2027 liegen noch nicht vor.",
  },
  {
    dokument: "AVR DWBO — Anlage 9 (Euro-Tabellen ab 01.07.2027, außerhalb Stand 2026-09-07)",
    herausgeber: "Arbeitsrechtliche Kommission des Diakonischen Werkes Berlin-Brandenburg-schlesische Oberlausitz (AK DWBO)",
    url: "https://www.diakonie-portal.de/diadwbo-uploads/user_upload/UEber_uns/Arbeitsrecht/AK/AVR/AVR_DWBO_Stand_2026-09-07.pdf",
    fassungStand: "2026-09-07",
    gueltigAb: "2027-07-01",
    gueltigBis: null,
    region: "avr-dwbo",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Anlage 8 (Teile A & B inkl. 2027–2030 Staffeln) und Anlage 9 (01.01.2026–30.06.2027; West/Ost identisch) sind vollständig verifiziert; Anlage-9-Eurotabellen ab 01.07.2027 sind im Stand 2026-09-07 nicht enthalten.",
  },
  {
    dokument: "BAT-KF — Folgetabellen nach 31.03.2027 / TV-Ärzte-KF nach 31.07.2027",
    herausgeber: "Arbeitsrechtliche Kommission Rheinland-Westfalen-Lippe (ARK-RWL) / EKvW",
    url: "https://www.kirchenrecht-ekvw.de/document/6103",
    fassungStand: "2026-04-22",
    gueltigAb: null,
    gueltigBis: null,
    region: "bat-kf-rwl",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "§ 6 Abs. 4 Satz 1–4 BAT-KF (1100, document/6105: bezahlte Kurzpausen im Schichtbetrieb, 11 h Ruhezeit, max. 2×/Wo. auf 9 h bei 13-Wochen-Ausgleich; ARR 26.10.2016, KABl. 2016 S. 438), Anlage 4a (https://www.kirchenrecht-ekvw.de/document/7075, Ordnungsnr. 1100-4a, gültig ab 01.05.2026, ARR 28.05.2025), Anlage 5 (1100-5 ab 01.05.2026) und Anlage 6 (1100-6 inkl. KABl. 2026 I Nr. 34 S. 78–80 bis 2027) sind öffentlich HTTP 200 verifiziert; Folgeabschlüsse nach 31.03.2027 / 31.07.2027 offen.",
  },
  {
    dokument: "AR-AVR Baden — Detailabgleich übriger §§ 20, 20a, Anlage 8, Urlaubs-Grunddauer & allgemeiner Entgelttabelle Anlage 2 (Einwendungsregister)",
    herausgeber: "Evangelische Landeskirche in Baden / Diakonisches Werk Baden",
    url: "https://www.kirchenrecht-baden.de/document/4083",
    fassungStand: "2025-07-30",
    gueltigAb: null,
    gueltigBis: null,
    region: "avr-baden",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "regional_unterschiedlich",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Verifiziert sind § 9 Abs. 1, § 9a Abs. 1–4, § 9e Abs. 4 (Nachtarbeit 21:00–06:00 Uhr), § 15 Abs. 4a inkl. Ergänzungstabelle 59116.pdf (EG 1–4, 2026–2027), § 20a Buchst. d und § 28b (gestrichen seit 01.01.2022). Die EG 1–4 Erfahrungsstufe-1-Werte in 59116.pdf (01.03.2026 & 01.09.2026) entsprechen AVR.DD Anlage 2 centgenau; mangels öffentlichem badischem Einwendungsregister gem. § 3 Abs. 2 AR-AVR und konsolidierter badischer Gesamtausgabe bleiben entgeltrunde, übrige § 20a, schichtzulagen, Anlage 8 und Urlaubs-Grunddauer fail-closed null.",
  },
  {
    dokument: "AVR-Württemberg (Erstes Buch) — kein konsolidiertes Gesamtstand-Datum, eigene Ruhezeitabweichung (§ 5 ArbZG gilt), Dynamisierung § 8 Abs. 5–6 / § 49a Abs. 2 ab 01.01.2027 & Folgerunde nach 31.03.2027",
    herausgeber: "Diakonisches Werk Württemberg / Arbeitsrechtliche Kommission Württemberg",
    url: "https://www.xn--avr-wrttemberg-ksb.de/",
    fassungStand: "2026-05-29",
    gueltigAb: null,
    gueltigBis: null,
    region: "avr-wuerttemberg",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Verifiziert sind §§ 6–8, 26 (30 → 31 AT ab 2027), 27, 39 Abs. 4 Buchst. c (31.03.2027), Ergänzungsbestimmung §§ 6–8 (60 € / 96 h), Anlage A (01.04.2025–31.03.2027), BT-K § 46 + Anlage G, BT-B §§ 45/46/49a + Anlage G (WP-Slugs lauten noch 2021-2022). Offen bleiben die Ruhezeitklausel (keine eigene Abweichung, § 5 ArbZG gilt) sowie künftige Dynamisierungsschritte nach 31.12.2026 / Folgetabellen nach 31.03.2027.",
  },
  {
    dokument: "KTD — abweichende Ruhezeit (§ 5 ArbZG gilt) & Folgerunde nach 31.12.2027",
    herausgeber: "Verband kirchlicher und diakonischer Dienstgeber in der Ev.-Luth. Kirche in Norddeutschland e. V. (VKDN)",
    url: "https://vkdn-nordkirche.de/assets/content/doc/tarifvertraege_ktd/KTD_2027%20%C3%84TV%2033.pdf",
    fassungStand: "2026-06-24",
    gueltigAb: null,
    gueltigBis: null,
    region: "ktd-nord",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "fachlich_bewusst_nicht_pauschal",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "Stundenentgelttabellen Abt. 1–5 (gedr. S. 68–81 / PDF S. 74–87; lt. PDF nicht Bestandteil des KTD, ohne Gewähr) sowie § 19-Urlaubsvorwert 2026 (30 AT, VKDN Newsletter 6-2026) sind verifiziert eingepflegt. Keine abweichende KTD-Ruhezeit im Manteltext (§ 5 ArbZG 11 h gilt); Werte ab 01.01.2028 offen.",
  },
  {
    dokument: "TV DN — etwaige 13. ÄTV nach Laufzeitende 31.12.2027",
    herausgeber: "Diakonischer Dienstgeberverband Niedersachsen e. V. (DDN)",
    url: "https://www.ddniedersachsen.de/assets/contract/tv-dn-i.d.f.d.-12.-atv_durchgeschrieben-2026_04-10.pdf",
    fassungStand: "2025-12-02 (12. ÄTV, durchgeschrieben 2026-04-10)",
    gueltigAb: "2028-01-01",
    gueltigBis: null,
    region: "tv-dn-niedersachsen",
    epistemischerStatus: "offen",
    zugang: "teilweise_offen",
    p004Kategorie: "nicht_oeffentlich_tarif",
    wert: null,
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
    hinweis: "12. ÄTV (Manteltext §§ 8–18, 32, Anlage IV A/B, Entgeltsteigerungen sowie Stundenentgelttabellen Teil B IV Nr. 1a/1b, PDF S. 50–55) ist vollständig verifiziert eingepflegt. Künftige 13. ÄTV nach Laufzeitende 31.12.2027 liegt noch nicht vor (null).",
  },
]);

/* ==========================================================================
   DOKUMENTIERTE ABWEICHUNGEN ZUM BESTEHENDEN ENTWURF `avr-dd-bundesrahmen-2026`
   IN `server/lib/tarifvorlagen.mjs` (NUR BERICHT, KEINE DIREKTE ÄNDERUNG)
   ========================================================================== */

export const AVR_TARIFVORLAGE_ABWEICHUNGEN = tiefFrieren([
  {
    feld: "zuschlagssaetze[id=samstag].bedingung",
    entwurfInTarifvorlagen: "bereits angeglichen („ohne Schicht-/Wechselschicht-Ausschluss“)",
    primaerquelleAvrdd20260901: "§ 20a Abs. 1 Satz 2 Buchst. f AVR.DD (S. 58) lautet wörtlich: „für Arbeit an Samstagen in der Zeit von 13.00 bis 21.00 Uhr 15 v. H.“ — ohne Schicht-/Wechselschicht-Ausschluss (in tarifvorlagen.mjs bereits umgesetzt).",
  },
  {
    feld: "zuschlagssaetze[id=feiertag-werktag].bedingung",
    entwurfInTarifvorlagen: "bereits angeglichen (inkl. Hinweis auf regionale Werke)",
    primaerquelleAvrdd20260901: "Übereinstimmend mit § 20a Buchst. d AVR.DD (gestrichen): Im Bundesrahmen kein genereller eigener Zeitzuschlag für 24.12./31.12.; regionale Werke (z. B. AVR DWBO, BAT-KF, AVR-Wü, AVR.KW, AR-AVR Baden) sehen dagegen eigene Zuschläge vor (in tarifvorlagen.mjs bereits ergänzt).",
  },
  {
    feld: "zuschlagssaetze[id=bereitschaftsdienst-nacht]",
    entwurfInTarifvorlagen: "bereits angeglichen (§ 28b Abs. 6, zeitraumVon/Bis 21:00–06:00, bezugsbasis „anlage9_ueberstundenentgelt“); kumulativMitNacht weiterhin null",
    primaerquelleAvrdd20260901: "§ 28b Abs. 6 AVR.DD (S. 83): Nicht-ärztliche Mitarbeitende in Krankenhäusern erhalten 15 v. H. des Überstundenentgelts gemäß Anlage 9 AVR für Bereitschaftsdienst von 21:00 bis 06:00 Uhr (nicht in Freizeit abgeltbar). In tarifvorlagen.mjs übernommen; kumulativMitNacht bleibt für § 28b Abs. 6 bewusst null.",
  },
  {
    feld: "zuschlagssaetze[*].kumulativMitNacht",
    entwurfInTarifvorlagen: "bereits angeglichen: true für nacht, sonntag, feiertag-werktag, feiertag-sonntag und samstag; lediglich bereitschaftsdienst-nacht bleibt null",
    primaerquelleAvrdd20260901: "§ 20a Abs. 2 Unterabs. 1 AVR.DD (S. 58): Nur b), c) und f) schließen sich gegenseitig aus (höchster Zuschlag). Nachtarbeit e) und Überstunden a) stehen nicht in dieser Ausschlussliste (für § 20a-Zeitzuschläge in tarifvorlagen.mjs bereits als kumulativMitNacht: true übernommen; § 28b Abs. 6 bleibt offen null).",
  },
  {
    feld: "einstellungenVorlage (wochenstunden, urlaubsanspruch, ruhezeit, maxTagesstunden, ausgleichWochen)",
    entwurfInTarifvorlagen: "alle null (bewusst zurückgestellt — HOLD Item 5)",
    primaerquelleAvrdd20260901: "Verifiziert: 39 h/Woche (§ 9 Abs. 1), 31 Arbeitstage Urlaub (§ 28a Abs. 1), 11 h Ruhezeit (10 h/9 h mit Ausgleich § 9a Abs. 3–4), 8 h/10 h Tageshöchstzeit (§ 9 Abs. 3), 1 Kalenderjahr Ausgleich (§ 9 Abs. 1 Satz 3). Bleibt in tarifvorlagen.mjs bewusst null, damit der 52-Wochen-Ausgleichszeitraum nicht ungeprüft gegen die 24-Wochen-ArbZG-§ 3-Schranke gesetzt wird.",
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
    { gueltigAb: "2025-03-01", gueltigBis: "2026-08-31", wert: AVRDD_ANLAGE9_20250301, quelle: Q_AVRDD_20250301, hinweis: "Anlage 9 AVR.DD vom 01.03.2025 bis 31.08.2026 (avrdd_20250301.pdf S. 170; alle 13 Entgeltgruppen)." },
    { gueltigAb: "2026-09-01", gueltigBis: null, wert: AVRDD_ANLAGE9_20260901, quelle: Q_AVRDD_202609, hinweis: "Anlage 9 AVR.DD ab 01.09.2026 (104 v. H. Basisstufe Anlage 2; alle 13 Entgeltgruppen)." },
  ], stichtag, "tabelle_eur_je_stunde", "Kein verifizierter Anlage-9-Tabellenstand vor 2025-03-01 (fail-closed null).");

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
    { gueltigAb: "2025-01-01", gueltigBis: "2026-03-31", wert: 33.28, quelle: Q_AVRDD_ANLAGE8A_2025, hinweis: "Anlage 8a § 3 Abs. 2 Satz 2 AVR.DD (avrdd_20260901.pdf S. 146): ab 01.01.2025, nicht zusatzversorgungspflichtig." },
    { gueltigAb: "2026-04-01", gueltigBis: null, wert: 33.95, quelle: Q_ARKDD_RS_20261130, hinweis: "Schlichtungsspruch 17.11.2026 Ziff. A.I.1.b) → § 3 Abs. 2 Satz 2 (rs_20261130.pdf S. 2): +2,0 v.H. ab 01.04.2026, nicht zusatzversorgungspflichtig." },
  ], stichtag, "eur_je_einsatz", "Kein verifizierter Einsatzzuschlag vor 2025-01-01 (fail-closed null).");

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
      ruhezeitStunden: offenerWert(
        "stunden",
        "Anlage 8a § 1 Abs. 2 Satz 2 AVR.DD (avrdd_20260901.pdf S. 145) schließt § 9a ausdrücklich aus; kein eigener fester Ruhezeit-Stundensatz in Anlage 8a. Es gilt die gesetzliche Ruhezeit (§ 5 ArbZG, 11 h) vorbehaltlich der Öffnungsklauseln § 6 Abs. 4 (DV nach §§ 7, 12 ArbZG), § 9 Abs. 2 (BD bis 24 h) und § 11 Abs. 6 (S. 149, 152, 157).",
        Q_AVRDD_202609,
        {
          wert: 11,
          einheit: "stunden",
          norm: "§ 5 Abs. 1 ArbZG",
          quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__5.html",
          hinweis: "Gesetzlicher Grundwert 11 h; Öffnungsklauseln Anlage 8a (§ 6 Abs. 4, § 9 Abs. 2, § 11 Abs. 6 i. V. m. §§ 7, 12 ArbZG) bleiben tarif-/betriebsspezifisch.",
        },
      ),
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
      erholungsurlaub5TageWoche: wertEintrag(31, "arbeitstage_je_jahr", Q_AVRDD_ANLAGE8A_2025, { hinweis: "Anlage 8a § 1 Abs. 2 Satz 4 AVR.DD (avrdd_20260901.pdf S. 145): § 28a Abs. 1 Satz 1 gilt mit der Maßgabe 31 Arbeitstage." }),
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

  const anlage9Tabelle = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-06-30", wert: AVRDWBO_ANLAGE9_20260101, quelle: Q_AVR_DWBO, hinweis: "Anlage 9 AVR DWBO (S. 205, West & Ost identisch ab 01.01.2026)." },
    { gueltigAb: "2026-07-01", gueltigBis: "2026-12-31", wert: AVRDWBO_ANLAGE9_20260701, quelle: Q_AVR_DWBO, hinweis: "Anlage 9 AVR DWBO (S. 206, West & Ost identisch)." },
    { gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", wert: AVRDWBO_ANLAGE9_20270101, quelle: Q_AVR_DWBO, hinweis: "Anlage 9 AVR DWBO (S. 207, West & Ost identisch; Tabellenstand endet am 30.06.2027)." },
  ], stichtag, "tabelle_eur_je_stunde", "Kein verifizierter Anlage-9-Eurotabellenstand außerhalb 2026-01-01..2027-06-30 (fail-closed null).");

  const bdTeilBStufen = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-12-31",
      wert: [
        { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.25 },
        { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.375 },
        { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.525 },
        { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.675 },
      ],
      quelle: Q_AVR_DWBO,
      hinweis: "Anlage 8 B Abs. 4 AVR DWBO (Jugendhilfe, bis 31.12.2026; ab 9. BD/Monat +15 %).",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-12-31",
      wert: [
        { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.29 },
        { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.43 },
        { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.585 },
        { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.72 },
      ],
      quelle: Q_AVR_DWBO,
      hinweis: "Anlage 8 B Abs. 4 AVR DWBO (Jugendhilfe, 2027; ab 9. BD/Monat +15 %; 2028: 33/49/64/78 %, 2029: 37/55/70/85 %, ab 01.01.2030 aufgehoben).",
    },
  ], stichtag, "faktor_staffel", "Anlage 8 B (Jugendhilfe) gilt ab 01.01.2026..31.12.2029 (hier bis 2027-12-31 abgebildet; ab 2030 gilt nur Anlage 8 A).");

  const bdNachtZuschlagAb2027 = stichtagAuswahl([
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: 10, quelle: Q_AVR_DWBO, hinweis: "Anlage 8 A Abs. 4 Satz 4 AVR DWBO ab 01.07.2027: 10 v. H. für nächtlichen BD im Zeitfenster § 9e Abs. 4 (20:00–06:00 Uhr)." },
  ], stichtag, "prozent", "Vor 2027-07-01 kein gesonderter nächtlicher BD-Zuschlag in Anlage 8 A Abs. 4.");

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
      feiertagAmSonntagUndVorfest: wertEintrag(60, "prozent", Q_AVR_DWBO, { hinweis: "§ 20a Abs. 1 Satz 2 Buchst. c bb: Wochenfeiertage sowie 24./31.12. ab 14:00 Uhr, die auf einen Sonntag fallen." }),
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
    bereitschaftUndRufbereitschaft: {
      anlage: "Anlage 8 AVR DWBO (Teile A & B)",
      stufenTeilA: wertEintrag(
        [
          { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.40, hinweis: "Hochstufung nach B bei Ø >3× Inanspruchnahme 22:00–06:00 Uhr." },
          { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.60 },
          { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.75 },
          { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.90 },
        ],
        "faktor_staffel",
        Q_AVR_DWBO,
        { hinweis: "Anlage 8 A Abs. 3 AVR DWBO (S. 174): ab 6. BD/Monat +10 %; B–D Ø max. 6 / höchstens 8 BD/Monat (72/Jahr)." },
      ),
      stufenTeilBJugendhilfe: bdTeilBStufen,
      nachtBdZuschlagTeilA: bdNachtZuschlagAb2027,
      maxTagesdauerStunden: wertEintrag({ stufeABCOhneDv: 16, stufeDOhneDv: 14, mitDv: 24, optOutWocheDurchschnitt: 58 }, "stunden", Q_AVR_DWBO, { hinweis: "Anlage 8 A Abs. 2–2b / B Abs. 3 (S. 173–177); bei 60 h/Woche → 2×24 h Ruhezeit Folgewoche." }),
      rufbereitschaftFaktor: wertEintrag(0.125, "faktor", Q_AVR_DWBO, { hinweis: "Anlage 8 A Abs. 8–9 / B Abs. 6–8 (S. 176, 180): 12,5 % als Arbeitszeit; 3 h Garantie außerhalb Aufenthaltsort; max. 12×/Monat; Ruhezeitkürzung ≤ ½ binnen 8 Wochen." }),
    },
    anlage9Tabelle,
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

  const tvAerzteKfUrlaub = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 30, quelle: Q_BATKF_ANL6_EKVW, hinweis: "Anlage 6 (TV-Ärzte-KF) § 25 Abs. 1 Satz 2 (bis 31.12.2026; Vorgängerfassung seit ARR 10.12.2014)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 31, quelle: Q_BATKF_KABL_2026_34, hinweis: "Anlage 6 (TV-Ärzte-KF) § 25 Abs. 1 Satz 2 ab 01.01.2027 (KABl. EKvW 2026 I Nr. 34 S. 80)." },
  ], stichtag, "arbeitstage_je_jahr", "Vor 2026-01-01 nicht als 2026/2027-Referenz geladen (fail-closed null).");

  const tvAerzteKfNachtfenster = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: { von: "21:00", bis: "06:00" }, quelle: Q_BATKF_ANL6_EKVW, hinweis: "Anlage 6 (TV-Ärzte-KF) § 6 Abs. 8 (bis 31.12.2026; Vorgängerfassung zuletzt geändert ARR 19.03.2025)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { von: "20:00", bis: "06:00" }, quelle: Q_BATKF_KABL_2026_34, hinweis: "Anlage 6 (TV-Ärzte-KF) § 6 Abs. 8 ab 01.01.2027 (KABl. EKvW 2026 I Nr. 34 S. 79)." },
  ], stichtag, "zeitfenster", "Vor 2026-01-01 nicht als 2026/2027-Referenz geladen (fail-closed null).");

  const tvAerzteKfNachtZuschlag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 22.5, quelle: Q_BATKF_ANL6_EKVW, hinweis: "Anlage 6 (TV-Ärzte-KF) § 7 Abs. 1 Satz 2 b (bis 31.12.2026; Vorgängerfassung zuletzt geändert ARR 19.03.2025)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 25, quelle: Q_BATKF_KABL_2026_34, hinweis: "Anlage 6 (TV-Ärzte-KF) § 7 Abs. 1 Satz 2 b ab 01.01.2027 (KABl. EKvW 2026 I Nr. 34 S. 79)." },
  ], stichtag, "prozent", "Vor 2026-01-01 nicht als 2026/2027-Referenz geladen (fail-closed null).");

  const tvAerzteKfSchicht = stichtagAuswahl([
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { wechselschichtMonat: 315, schichtMonat: 315 }, quelle: Q_BATKF_KABL_2026_34, hinweis: "Anlage 6 (TV-Ärzte-KF) § 7 Abs. 4–5 ab 01.01.2027 (KABl. EKvW 2026 I Nr. 34 S. 79)." },
  ], stichtag, "eur_je_monat", "Vor 2027-01-01 keine hier extrahierten TV-Ärzte-KF-Schichtzulagen (fail-closed null).");

  const tvAerzteKfRettungsdienst = stichtagAuswahl([
    { gueltigAb: "2026-02-01", gueltigBis: "2027-07-31", wert: 28.70, quelle: Q_BATKF_KABL_2026_34, hinweis: "§ 18 Satz 2 TV-Ärzte-KF ab 01.02.2026 (vorher 27,86 €; Mindestlaufzeit Anlage 6 gemäß RS/ARR bis mind. 31.07.2027)." },
  ], stichtag, "eur_je_einsatz", "Vor 2026-02-01 bzw. nach 2027-07-31 nicht geladen (fail-closed null).");

  const tvAerzteKfDienstplanFrist = stichtagAuswahl([
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 1, quelle: Q_BATKF_KABL_2026_34, hinweis: "§ 9 Abs. 3 TV-Ärzte-KF ab 01.01.2027: Sanktion +10 % / +10 %-Punkte (auch bei Änderung < 4 Tage vorher)." },
  ], stichtag, "monat", "Vor 2027-01-01 gilt die Altregelung vor ARR 22.04.2026 § 3 (fail-closed null).");

  const tvAerzteKfAnlageA = stichtagAuswahl([
    { gueltigAb: "2026-02-01", gueltigBis: "2027-07-31", wert: BATKF_TVAERZTE_ANLAGE_A_20260201, quelle: Q_BATKF_KABL_2026_34, hinweis: "Anlage A TV-Ärzte-KF (40 h/Wo.), gültig ab 01.02.2026 mind. bis 31.07.2027 (KABl. EKvW 2026 I Nr. 34 S. 78)." },
  ], stichtag, "tabelle_eur_je_monat", "Außerhalb 2026-02-01..2027-07-31 (fail-closed null).");

  const anlage5Tabellen = stichtagAuswahl([
    { gueltigAb: "2026-05-01", gueltigBis: "2027-03-31", wert: BATKF_ANLAGE5_20260501, quelle: Q_BATKF_ANL5_EKVW, hinweis: "Anlage 5 BAT-KF (1100-5): BD-Stundenentgelte für Anlage 1, Anlage 2, KiTa SE, SuE SD ab 01.05.2026 (Mindestlaufzeit RS 9/2025 bis 31.03.2027; kein explizites Ablaufdatum in 1100-5)." },
  ], stichtag, "tabelle_eur_je_stunde", "Vor 2026-05-01 bzw. nach RS-9/2025-Mindestlaufzeit 2027-03-31 nicht als verifizierter Stand geladen (fail-closed null).");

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
      pausenRegel: wertEintrag("kurzpausen_schichtbetrieb_bezahlt", "normverweis", Q_BATKF_EKVW, { hinweis: "§ 6 Abs. 4 Satz 1–2 BAT-KF (ARR 26.10.2016, KABl. 2016 S. 438): in Schichtbetrieben auf Kurzpausen von angemessener Dauer aufteilbar; Zeit wird als Arbeitszeit gerechnet." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_BATKF_EKVW, { hinweis: "§ 6 Abs. 4 Satz 3 BAT-KF (ARR 26.10.2016, KABl. 2016 S. 438): ununterbrochene Ruhezeit von mindestens 11 Stunden." }),
      ruhezeitKuerzungMinStunden: wertEintrag(9, "stunden", Q_BATKF_EKVW, { hinweis: "§ 6 Abs. 4 Satz 4 BAT-KF (ARR 26.10.2016, KABl. 2016 S. 438): zweimal pro Woche um bis zu 2 h verkürzbar, wenn die Art der Arbeit dies erfordert und Ausgleich innerhalb von 13 Wochen." }),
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
    bereitschaftUndRufbereitschaft: {
      anlage5Tabellen2026: anlage5Tabellen,
      tvAerzteKfAnlage6: {
        wochenstundenVollzeit: wertEintrag(40, "stunden_je_woche", Q_BATKF_ANL6_EKVW, { hinweis: "§ 5 Abs. 1 TV-Ärzte-KF (Ausgleich 6 Kalendermonate)." }),
        nachtfenster: tvAerzteKfNachtfenster,
        nachtZuschlagProzent: tvAerzteKfNachtZuschlag,
        schichtzulagen: tvAerzteKfSchicht,
        rettungsdienstEinsatzzuschlagEur: tvAerzteKfRettungsdienst,
        bdStufen: wertEintrag(
          [
            { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 25, faktor: 0.70 },
            { stufe: "II", einsatzanteilVon: 25, einsatzanteilBis: 49, faktor: 1.00 },
          ],
          "faktor_staffel",
          Q_BATKF_ANL6_EKVW,
          { hinweis: "§ 8 Abs. 3–4 TV-Ärzte-KF: +17,5 % BD-Zuschlag, +25 % Nacht-BD (nicht in Freizeit), +25 %-Punkte Feiertags-BD." },
        ),
        rufbereitschaft: wertEintrag({ rbI_moFr: 2, rbI_saSoFt: 4, rbI_unter12hFaktor: 0.125, rbII_faktor: 0.25 }, "objekt", Q_BATKF_ANL6_EKVW, { hinweis: "§ 8 Abs. 1–2 TV-Ärzte-KF." }),
        dienstplanFristMonate: tvAerzteKfDienstplanFrist,
        erholungsurlaub5TageWoche: tvAerzteKfUrlaub,
        anlageATabelle: tvAerzteKfAnlageA,
      },
    },
    urlaub: {
      erholungsurlaub5TageWoche: urlaub,
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrBaden(stichtag) {
  const erfahrungsstufe2ZuschlagEg1Bis4 = stichtagAuswahl([
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2027-02-28",
      wert: { linearProzent: 2.0, geltungsbereich: "EG1-4_erfahrungsstufe_2" },
      quelle: Q_BADEN_59116,
      hinweis: "§ 15 Abs. 4a AR-AVR (document/4083 & 59116.pdf): +2 % gilt ausschließlich für Erfahrungsstufe 2 der EG 1–4 (aus Erfahrungsstufe 1 Anlage 2), KEINE allgemeine Entgeltrunde!",
    },
    {
      gueltigAb: "2027-03-01",
      gueltigBis: null,
      wert: { linearProzent: 4.0, geltungsbereich: "EG1-4_erfahrungsstufe_2" },
      quelle: Q_BADEN_59116,
      hinweis: "§ 15 Abs. 4a AR-AVR (document/4083 & 59116.pdf): +4 % gilt ausschließlich für Erfahrungsstufe 2 der EG 1–4 (aus Erfahrungsstufe 1 Anlage 2), KEINE allgemeine Entgeltrunde!",
    },
  ], stichtag, "prozent_erfahrungsstufe", "Vor 2026-03-01 nicht in § 15 Abs. 4a AR-AVR / 59116.pdf ausgewiesen (fail-closed null).");

  const ergaenzungstabelleZu15 = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: "2026-08-31", wert: BADEN_ERGAENZUNGSTABELLE_15["2026-03-01"], quelle: Q_BADEN_59116, hinweis: "Ergänzungstabelle zu § 15 Abs. 4a AR-AVR (EG 1–4) ab 01.03.2026." },
    { gueltigAb: "2026-09-01", gueltigBis: "2027-02-28", wert: BADEN_ERGAENZUNGSTABELLE_15["2026-09-01"], quelle: Q_BADEN_59116, hinweis: "Ergänzungstabelle zu § 15 Abs. 4a AR-AVR (EG 1–4) ab 01.09.2026." },
    { gueltigAb: "2027-03-01", gueltigBis: null, wert: BADEN_ERGAENZUNGSTABELLE_15["2027-03-01"], quelle: Q_BADEN_59116, hinweis: "Ergänzungstabelle zu § 15 Abs. 4a AR-AVR (EG 1–4) ab 01.03.2027." },
  ], stichtag, "tabelle_eur_je_monat", "Vor 2026-03-01 nicht in 59116.pdf enthalten (fail-closed null).");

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
    entgeltrunde: offenerWert("entgeltrunde", "Kein separates badisches Einwendungsregister (§ 3 Abs. 2 AR-AVR) bzw. vollständige Anlage-2-PDF veröffentlicht (59116.pdf EG 1–4 Erfahrungsstufe 1 stimmt 2026-03-01 & 2026-09-01 centgenau mit AVR.DD Anlage 2 überein); § 15 Abs. 4a (+2 %/+4 %) gilt ausschließlich für Erfahrungsstufe 2 der EG 1–4 (siehe erfahrungsstufe2ZuschlagEg1Bis4)."),
    erfahrungsstufe2ZuschlagEg1Bis4,
    ergaenzungstabelleZu15,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9 Abs. 1 Satz 1 (Abweichung liegt im Ausgleichszeitraum, nicht bei 39 h!)." }),
      ausgleichszeitraum: wertEintrag("24_wochen_oder_halbes_jahr", "zeitraum", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9 Abs. 1 Satz 3 (abweichend von 1 Kalenderjahr in AVR.DD Bund!)." }),
    },
    ruhezeitUndPausen: {
      pausenRegel: wertEintrag("gesetzlich_arbzg_4", "normverweis", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9a Abs. 1–2 (Bildschirmpause 5–10 min nach 50 min bei >60 min; Kurzpausen per DV)." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9a Abs. 3 Satz 1." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(10, "stunden", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9a Abs. 3 Satz 2 (Ausgleich binnen 4 Wochen auf ≥ 12 h)." }),
      ruhezeitKuerzungDvMinStunden: wertEintrag(9, "stunden", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9a Abs. 4 (Ausgleich längstens 8 Wochen; max. 1×/Wo. oder 2×/14 Tage)." }),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9e Abs. 4 (document/4083): Nachtarbeit ist die Arbeit zwischen 21.00 und 6.00 Uhr." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_BADEN_AR_AVR, { hinweis: "AR-AVR § 9e Abs. 4 (document/4083)." }),
    },
    zuschlaege: {
      vorfesttageOsternPfingstenOhneFa: wertEintrag(25, "prozent", Q_BADEN_AR_AVR, { hinweis: "AR-AVR zu § 20a Abs. 1 Buchst. d aa (nach 12:00 Uhr)." }),
      vorfesttageWeihnachtenNeujahrOhneFa: wertEintrag(100, "prozent", Q_BADEN_AR_AVR, { hinweis: "AR-AVR zu § 20a Abs. 1 Buchst. d bb (nach 12:00 Uhr)." }),
      uebrigeZuschlaege: offenerWert("prozent", "Dynamische Verweisung über § 3 Abs. 2 AR-AVR auf AVR.DD (§ 20a a–c, e); mangels öffentlichem badischem Einwendungsregister fail-closed null."),
    },
    schichtzulagen: offenerWert("objekt", "Nicht in AR-AVR 921.200 gesondert abgedruckt; dynamische Verweisung über § 3 Abs. 2 AR-AVR auf AVR.DD ohne öffentliches Einwendungsregister (fail-closed null)."),
    bereitschaftUndRufbereitschaft: offenerWert("objekt", "AR-AVR § 9 Abs. 3 verweist auf Anlage 8 (dynamisch über § 3 Abs. 2 AR-AVR ohne öffentliches Einwendungsregister; fail-closed null)."),
    urlaub: {
      erholungsurlaub5TageWoche: offenerWert(
        "arbeitstage_je_jahr",
        "§ 28a Abs. 8 ergänzt (Übergangsmonat), Grunddauer verweist dynamisch über § 3 Abs. 2 AR-AVR auf AVR.DD — § 28b ist seit 01.01.2022 gestrichen (GVBl. 2022 I Nr. 11 S. 38).",
        null,
        {
          wert: 20,
          wert6TageWoche: 24,
          einheit: "arbeitstage_je_jahr",
          norm: "§ 3 Abs. 1 BUrlG",
          quellenUrl: "https://www.gesetze-im-internet.de/burlg/__3.html",
          hinweis: "Gesetzlicher Mindesturlaub: 24 Werktage (6-Tage-Woche) bzw. umgerechnet 20 Arbeitstage (5-Tage-Woche); tariflicher Mehrurlaub bleibt offen.",
        },
      ),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

const AVR_WUE_ANLAGE_A_20250401 = [
  { eg: "15", stufen: [5669.12, 6039.84, 6453.36, 7017.89, 7598.61, 7980.65] },
  { eg: "14", stufen: [5153.96, 5489.64, 5928.03, 6414.51, 6956.78, 7346.09] },
  { eg: "13", stufen: [4767.62, 5135.53, 5554.35, 6009.06, 6544.14, 6834.5] },
  { eg: "12", stufen: [4295.43, 4718.78, 5213.52, 5762.47, 6406.61, 6712.24] },
  { eg: "11", stufen: [4153.35, 4542.72, 4908.58, 5305.54, 5848.79, 6154.45] },
  { eg: "10", stufen: [4012.19, 4317.28, 4664.1, 5040.24, 5459.1, 5596.64] },
  { eg: "9c", stufen: [3901.48, 4173.64, 4469.61, 4788.53, 5131.37, 5377.14] },
  { eg: "9b", stufen: [3676.89, 3929.0, 4089.07, 4562.79, 4843.49, 5168.65] },
  { eg: "9a", stufen: [3558.96, 3772.32, 3986.06, 4461.84, 4569.48, 4844.33] },
  { eg: "8", stufen: [3391.44, 3596.59, 3738.68, 3883.66, 4040.37, 4115.73] },
  { eg: "7", stufen: [3205.23, 3441.58, 3582.38, 3724.47, 3860.94, 3935.06] },
  { eg: "6", stufen: [3152.04, 3346.55, 3482.94, 3617.92, 3750.49, 3819.26] },
  { eg: "5", stufen: [3038.99, 3227.67, 3355.11, 3490.06, 3615.47, 3680.28] },
  { eg: "4", stufen: [2912.62, 3103.55, 3263.75, 3363.48, 3463.2, 3521.6] },
  { eg: "3", stufen: [2872.69, 3078.02, 3127.99, 3242.21, 3327.92, 3406.43] },
  { eg: "2", stufen: [2692.16, 2894.28, 2944.67, 3016.58, 3174.63, 3339.97] },
  { eg: "1", stufen: [null, 2465.52, 2498.86, 2540.55, 2579.42, 2679.47] },
  { eg: "15 Ü", stufen: [null, 6955.18, 7685.88, 8378.11, 8839.65, 8947.29] },
];

const AVR_WUE_ANLAGE_A_20260501 = [
  { eg: "15", stufen: [5827.86, 6208.96, 6634.05, 7214.39, 7811.37, 8204.11] },
  { eg: "14", stufen: [5298.27, 5643.35, 6094.01, 6594.12, 7151.57, 7551.78] },
  { eg: "13", stufen: [4901.11, 5279.32, 5709.87, 6177.31, 6727.38, 7025.87] },
  { eg: "12", stufen: [4415.7, 4850.91, 5359.5, 5923.82, 6586.0, 6900.18] },
  { eg: "11", stufen: [4269.64, 4669.92, 5046.03, 5454.1, 6012.56, 6326.77] },
  { eg: "10", stufen: [4124.53, 4438.16, 4794.69, 5181.37, 5611.95, 5753.35] },
  { eg: "9c", stufen: [4010.72, 4290.5, 4594.76, 4922.61, 5275.05, 5527.7] },
  { eg: "9b", stufen: [3779.84, 4039.01, 4203.56, 4690.55, 4979.11, 5313.37] },
  { eg: "9a", stufen: [3658.61, 3877.94, 4097.67, 4586.77, 4697.43, 4979.97] },
  { eg: "8", stufen: [3486.4, 3697.29, 3843.36, 3992.4, 4153.5, 4230.97] },
  { eg: "7", stufen: [3294.98, 3537.94, 3682.69, 3828.76, 3969.05, 4045.24] },
  { eg: "6", stufen: [3240.3, 3440.25, 3580.46, 3719.22, 3855.5, 3926.2] },
  { eg: "5", stufen: [3124.08, 3318.04, 3449.05, 3587.78, 3716.7, 3783.33] },
  { eg: "4", stufen: [2994.17, 3190.45, 3355.14, 3457.66, 3560.17, 3620.2] },
  { eg: "3", stufen: [2953.13, 3164.2, 3215.57, 3332.99, 3421.1, 3501.81] },
  { eg: "2", stufen: [2767.54, 2975.32, 3027.12, 3101.04, 3263.52, 3433.49] },
  { eg: "1", stufen: [null, 2534.55, 2568.83, 2611.69, 2651.64, 2754.5] },
  { eg: "15 Ü", stufen: [null, 7149.93, 7901.08, 8612.7, 9087.16, 9197.81] },
];

const AVR_WUE_ANLAGE_G_BTK = {
  "2025-04-01": {
    anlageA: [
      ["EG 15", 36.23], ["EG 14", 33.41], ["EG 13", 31.96], ["EG 12", 30.22],
      ["EG 11", 27.65], ["EG 10", 25.47], ["EG 9c", 25.39], ["EG 9b", 24.07],
      ["EG 9a", 23.28], ["EG 8", 22.81], ["EG 7", 21.85], ["EG 6", 20.93],
      ["EG 5", 20.11], ["EG 4", 19.16], ["EG 3", 18.41], ["EG 2 Ü", 17.67],
      ["EG 2", 17.31], ["EG 1", 14.37], ["EG 15 Ü", 41.48],
    ],
    aerzte: [
      ["§ 51 Abs. 3 BT-K", 49.11], ["§ 51 Abs. 4 BT-K", 46.06], ["II", 41.63], ["I", 34.26],
    ],
    anlageE: [
      ["P 16", 32.85], ["P 15", 30.68], ["P 14", 28.99], ["P 13", 27.17],
      ["P 12", 26.16], ["P 11", 25.22], ["P 10", 24.08], ["P 9", 23.7],
      ["P 8", 22.66], ["P 7", 21.7], ["P 6", 20.11], ["P 5", 18.67],
    ],
  },
  "2026-05-01": {
    anlageA: [
      ["EG 15", 37.24], ["EG 14", 34.35], ["EG 13", 32.85], ["EG 12", 31.07],
      ["EG 11", 28.42], ["EG 10", 26.18], ["EG 9c", 26.1], ["EG 9b", 24.74],
      ["EG 9a", 23.93], ["EG 8", 23.45], ["EG 7", 22.46], ["EG 6", 21.52],
      ["EG 5", 20.67], ["EG 4", 19.7], ["EG 3", 18.93], ["EG 2 Ü", 18.16],
      ["EG 2", 17.79], ["EG 1", 14.77], ["EG 15 Ü", 42.64],
    ],
    aerzte: [
      ["§ 51 Abs. 3 BT-K", 50.49], ["§ 51 Abs. 4 BT-K", 47.35], ["II", 42.8], ["I", 35.22],
    ],
    anlageE: [
      ["P 16", 33.77], ["P 15", 31.54], ["P 14", 29.8], ["P 13", 27.93],
      ["P 12", 26.89], ["P 11", 25.93], ["P 10", 24.75], ["P 9", 24.36],
      ["P 8", 23.29], ["P 7", 22.31], ["P 6", 20.67], ["P 5", 19.19],
    ],
  },
};

const AVR_WUE_ANLAGE_G_BTB = {
  "2025-04-01": {
    anlageA: [
      ["EG 15", 42.31], ["EG 14", 39.05], ["EG 13", 35.8], ["EG 12", 35.1],
      ["EG 11", 34.63], ["EG 10", 31.45], ["EG 9c", 27.59], ["EG 9b", 26.93],
      ["EG 9a", 26.25], ["EG 8", 25.06], ["EG 7", 24.12], ["EG 6", 23.29],
      ["EG 5", 21.86], ["EG 4", 21.17], ["EG 3", 20.56], ["EG 2", 19.93],
      ["EG 1", 16.1], ["EG 15 Ü", 45.54],
    ],
    anlageE: [
      ["P 16", 37.71], ["P 15", 34.92], ["P 14", 32.92], ["P 13", 30.97],
      ["P 12", 29.48], ["P 11", 28.69], ["P 10", 27.22], ["P 9", 26.62],
      ["P 8", 26.09], ["P 7", 25.11], ["P 6", 22.96], ["P 5", 21.16],
    ],
    handwerkAb2026: [
      ["9a", 26.9], ["8", 25.93], ["7", 24.78], ["6", 23.82],
      ["5", 22.78], ["4", 21.73], ["3", 20.87], ["2Ü", 20.0], ["2", 19.47],
    ],
  },
  "2026-05-01": {
    anlageA: [
      ["EG 15", 43.49], ["EG 14", 40.14], ["EG 13", 36.8], ["EG 12", 36.08],
      ["EG 11", 35.6], ["EG 10", 32.33], ["EG 9c", 28.36], ["EG 9b", 27.68],
      ["EG 9a", 26.99], ["EG 8", 25.76], ["EG 7", 24.8], ["EG 6", 23.94],
      ["EG 5", 22.47], ["EG 4", 21.76], ["EG 3", 21.14], ["EG 2", 20.49],
      ["EG 1", 16.55], ["EG 15 Ü", 46.82],
    ],
    anlageE: [
      ["P 16", 38.77], ["P 15", 35.9], ["P 14", 33.84], ["P 13", 31.84],
      ["P 12", 30.31], ["P 11", 29.49], ["P 10", 27.98], ["P 9", 27.37],
      ["P 8", 26.82], ["P 7", 25.81], ["P 6", 23.6], ["P 5", 21.75],
    ],
    handwerkAb2026: [
      ["9a", 27.65], ["8", 26.66], ["7", 25.47], ["6", 24.49],
      ["5", 23.42], ["4", 22.34], ["3", 21.45], ["2Ü", 20.56], ["2", 20.02],
    ],
  },
};

function baueAvrWuerttemberg(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    {
      gueltigAb: "2025-04-01",
      gueltigBis: "2026-04-30",
      wert: { linearProzent: 3.0, mindestbetragEur: 110 },
      quelle: Q_WUERTTEMBERG_ANLAGE_A_2025,
      hinweis: "Anlage A (VKA) 01.04.2025–30.04.2026 (+3,0 % mind. 110 € ggü. Stand bis 31.03.2025; 106/106 Zellen exakt geprüft).",
    },
    {
      gueltigAb: "2026-05-01",
      gueltigBis: "2027-03-31",
      wert: { linearProzent: 2.8, mindestbetragEur: null },
      quelle: Q_WUERTTEMBERG_ANLAGE_A_2026,
      hinweis: "Anlage A (VKA) ab 01.05.2026 (+2,8 % linear ggü. 01.04.2025; 106/106 Zellen exakt geprüft; § 39 Abs. 4 Buchst. c: frühestens zum 31.03.2027 kündbar).",
    },
  ], stichtag, "entgeltrunde", "Außerhalb der verifizierten AVR-Wü/I-Anlage-A-Laufzeit 01.04.2025–31.03.2027 (fail-closed null).");

  const anlageATabelle = stichtagAuswahl([
    { gueltigAb: "2025-04-01", gueltigBis: "2026-04-30", wert: AVR_WUE_ANLAGE_A_20250401, quelle: Q_WUERTTEMBERG_ANLAGE_A_2025, hinweis: "Anlage A (VKA) EG 1–15 & 15 Ü, Stufen 1–6 (01.04.2025–30.04.2026)." },
    { gueltigAb: "2026-05-01", gueltigBis: "2027-03-31", wert: AVR_WUE_ANLAGE_A_20260501, quelle: Q_WUERTTEMBERG_ANLAGE_A_2026, hinweis: "Anlage A (VKA) EG 1–15 & 15 Ü, Stufen 1–6 (ab 01.05.2026, Laufzeit mind. bis 31.03.2027 gem. § 39 Abs. 4 Buchst. c)." },
  ], stichtag, "tabelle_eur_je_monat", "Anlage A außerhalb 01.04.2025–31.03.2027 nicht hinterlegt (fail-closed null).");

  const anlageGBtkTabelle = stichtagAuswahl([
    { gueltigAb: "2025-04-01", gueltigBis: "2026-04-30", wert: AVR_WUE_ANLAGE_G_BTK["2025-04-01"], quelle: Q_WUERTTEMBERG_ANLAGE_G_BTK, hinweis: "Anlage G zu § 46 Abs. 4 BT-K 01.04.2025–30.04.2026 (WP-Slug lautet noch 2021-2022)." },
    { gueltigAb: "2026-05-01", gueltigBis: "2027-03-31", wert: AVR_WUE_ANLAGE_G_BTK["2026-05-01"], quelle: Q_WUERTTEMBERG_ANLAGE_G_BTK, hinweis: "Anlage G zu § 46 Abs. 4 BT-K ab 01.05.2026 (Laufzeit mind. bis 31.03.2027 gem. § 39 Abs. 4 Buchst. c; WP-Slug lautet noch 2021-2022)." },
  ], stichtag, "tabelle_eur_je_stunde", "Anlage G BT-K außerhalb 01.04.2025–31.03.2027 nicht hinterlegt (fail-closed null).");

  const anlageGBtbTabelle = stichtagAuswahl([
    {
      gueltigAb: "2025-04-01",
      gueltigBis: "2025-12-31",
      wert: { ...AVR_WUE_ANLAGE_G_BTB["2025-04-01"], handwerkAb2026: null },
      quelle: Q_WUERTTEMBERG_ANLAGE_G_BTB,
      hinweis: "Anlage G zu § 46 Abs. 4 BT-B 01.04.2025–31.12.2025 (Abschnitt III Maßgabe handwerklich gilt erst ab 01.01.2026, daher fail-closed null; WP-Slug lautet noch 2021-2022).",
    },
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-04-30",
      wert: AVR_WUE_ANLAGE_G_BTB["2025-04-01"],
      quelle: Q_WUERTTEMBERG_ANLAGE_G_BTB,
      hinweis: "Anlage G zu § 46 Abs. 4 BT-B 01.01.2026–30.04.2026 (inkl. Abschnitt III Maßgabe handwerklich ab 01.01.2026; WP-Slug lautet noch 2021-2022).",
    },
    {
      gueltigAb: "2026-05-01",
      gueltigBis: "2027-03-31",
      wert: AVR_WUE_ANLAGE_G_BTB["2026-05-01"],
      quelle: Q_WUERTTEMBERG_ANLAGE_G_BTB,
      hinweis: "Anlage G zu § 46 Abs. 4 BT-B ab 01.05.2026 (Laufzeit mind. bis 31.03.2027; WP-Slug lautet noch 2021-2022).",
    },
  ], stichtag, "tabelle_eur_je_stunde", "Anlage G BT-B außerhalb 01.04.2025–31.03.2027 nicht hinterlegt (fail-closed null).");

  const urlaub = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 30, quelle: Q_WUERTTEMBERG_26, hinweis: "§ 26 Abs. 1 Satz 2 AVR-Wü/I (bis 31.12.2026)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 31, quelle: Q_WUERTTEMBERG_26, hinweis: "§ 26 Abs. 1 Satz 2 AVR-Wü/I ab 01.01.2027 (Kündigungsmöglichkeit § 39 Abs. 4 Buchst. j beachten)." },
  ], stichtag, "arbeitstage_je_jahr", "Vor 2026-01-01 nicht als 2026/2027-Referenz geladen (fail-closed null).");

  const wechselschichtMonat = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 200, quelle: Q_WUERTTEMBERG_8, hinweis: "§ 8 Abs. 5 AVR-Wü/I (nicht ständig: 1,18 €/h; Protokollerklärung: Dynamisierung nach 31.12.2026)." },
  ], stichtag, "eur_je_monat", "Ab 2027-01-01 wegen Dynamisierungsklausel (Protokollerklärung § 8 Abs. 5–6) bzw. vor 2026-01-01 fail-closed null.");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 100, quelle: Q_WUERTTEMBERG_8, hinweis: "§ 8 Abs. 6 AVR-Wü/I (nicht ständig: 0,59 €/h; auch für geteilten Dienst; Protokollerklärung: Dynamisierung nach 31.12.2026)." },
  ], stichtag, "eur_je_monat", "Ab 2027-01-01 wegen Dynamisierungsklausel (Protokollerklärung § 8 Abs. 5–6) bzw. vor 2026-01-01 fail-closed null.");

  const pflegeWechselschichtMonatBtB = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: { staendigEurMonat: 250, nichtStaendigEurStunde: 1.47 }, quelle: Q_WUERTTEMBERG_49A_BTB, hinweis: "§ 49a Abs. 2 BT-B (Dynamisierung bei allgemeinen Entgeltanpassungen nach 31.12.2026)." },
  ], stichtag, "objekt", "Ab 2027-01-01 wegen Dynamisierungsklausel (§ 49a Abs. 2 Satz 3 BT-B) bzw. vor 2026-01-01 fail-closed null.");

  return {
    region: "avr-wuerttemberg",
    name: "AVR-Württemberg — Erstes Buch (TVöD-VKA-orientiert)",
    regelwerkTyp: "avr_wuerttemberg_eigenstaendig",
    anwendungsbereich: "Diakonische Einrichtungen in Württemberg (TVöD-VKA-orientierte Eigenfassung; Online-Ausgabe ohne Gesamtstand-Datum, Sitemap zuletzt aktualisiert 2026-12-22, zitierte Tabellen lastmod 2026-05-27/29).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: "2026-05-29",
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    anlageATabelle,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_WUERTTEMBERG_6, { hinweis: "§ 6 Abs. 1 AVR-Wü/I (Abs. 1a: einvernehmliche Erhöhung bis 42 h möglich; frühestens kündbar 31.12.2029 gem. § 39 Abs. 4 Buchst. j)." }),
      ausgleichszeitraum: wertEintrag("1_jahr", "zeitraum", Q_WUERTTEMBERG_6, { hinweis: "§ 6 Abs. 2 AVR-Wü/I (bis zu 1 Jahr; bei ständiger Wechselschicht-/Schichtarbeit längerer Zeitraum zulässig)." }),
      anlageALaufzeitBis: wertEintrag("2027-03-31", "datum", Q_WUERTTEMBERG_39, { hinweis: "§ 39 Abs. 4 Buchst. c AVR-Wü/I: Anlagen A frühestens zum 31.03.2027 kündbar." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert(
        "stunden",
        "Nicht direkt aus AVR-Wü verifiziert; § 5 ArbZG (11 h) gilt als Untergrenze.",
        null,
        {
          wert: 11,
          einheit: "stunden",
          norm: "§ 5 Abs. 1 ArbZG",
          quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__5.html",
          hinweis: "Gesetzliche Mindestruhezeit 11 h; mögliche § 7-ArbZG-Öffnungsklausel in AVR-Wü bleibt offen.",
        },
      ),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_WUERTTEMBERG_7, { hinweis: "§ 7 Abs. 5 AVR-Wü/I." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_WUERTTEMBERG_7, { hinweis: "§ 7 Abs. 5 AVR-Wü/I." }),
    },
    zuschlaege: {
      bezugsbasis: wertEintrag("stufe_3_tabellenentgelt", "formel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 AVR-Wü/I." }),
      ueberstunden: wertEintrag({ "EG1-9b": 30, "EG9c-15Ue": 15 }, "prozent_staffel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. a i. V. m. Maßgabebestimmung." }),
      nacht: wertEintrag(20, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. b." }),
      sonntag: wertEintrag(25, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. c." }),
      feiertagOhneFa: wertEintrag(135, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d (Deckel gesamt 235 %)." }),
      feiertagMitFa: wertEintrag(35, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. d." }),
      vorfesttage24Und31Dez: wertEintrag(35, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. e (ab 06:00 Uhr)." }),
      samstag: wertEintrag(20, "prozent", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 2 Buchst. f (13:00–21:00 Uhr; BT-B § 49a Abs. 1: auch in Wechselschicht-/Schichtarbeit)." }),
      konkurrenzregel: wertEintrag("hoechster_aus_c_bis_f", "regel", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 1 Satz 3." }),
    },
    schichtzulagen: {
      wechselschichtMonat,
      schichtMonat,
      pflegeWechselschichtMonatBtB,
      einspringzuschlag: wertEintrag(
        { eurJeDienst: 60, vorlaufStundenMax: 96, teilzeitKuerzung: false, ausgleichMonate: 2, ausgleichDringendMonate: 3 },
        "objekt",
        Q_WUERTTEMBERG_ERG_6_8,
        { hinweis: "Ergänzungsbestimmung zu den §§ 6 bis 8 AVR-Wü/I (freiwillige kurzfristige Übernahme an dienstfreien Tagen)." },
      ),
    },
    bereitschaftUndRufbereitschaft: {
      rufbereitschaftPauschale: wertEintrag({ moBisFr: 2, saSoFt: 4 }, "stundenentgelte_je_tag", Q_WUERTTEMBERG_8, { hinweis: "§ 8 Abs. 3 Satz 2." }),
      bereitschaftsdienstStufen: wertEintrag(
        [
          { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 25, faktor: 0.60 },
          { stufe: "II", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.75 },
          { stufe: "III", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.90 },
        ],
        "faktor_staffel",
        Q_WUERTTEMBERG_46_BTK,
        { hinweis: "Teil 3.2 Krankenhäuser (BT-K) § 46 Abs. 1 AVR-Wü/I (Abs. 3: 28,5 %; Abs. 5: Feiertag +25 %; Abs. 6: Nacht +15 %)." },
      ),
      bereitschaftsdienstStufenBtB: wertEintrag(
        {
          einsatzanteilStaffel: [
            { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.15 },
            { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.25 },
            { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.40 },
            { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.55 },
          ],
          monatsanzahlZuschlag: { bd1Bis8: 0.25, bd9Bis12: 0.35, abBd13: 0.45 },
          erholungsheimeFaktor: 0.25,
          erholungsheimeAbBd9Zusatz: 0.15,
          nachtZuschlagProzent: 15,
        },
        "objekt",
        Q_WUERTTEMBERG_46_BTB,
        { hinweis: "Teil 3.3 Pflege- und Betreuungseinrichtungen (BT-B) § 46 Abs. 1, 3, 5 AVR-Wü/I." },
      ),
      bereitschaftsdienstGrenzenBtB: wertEintrag(
        {
          maxStundenNormal: { stufenAB: 16, stufenCD: 13 },
          maxStundenDv: 24,
          optOutWochenSchnittMax: { stufenAB: 58, stufenCD: 54 },
        },
        "objekt",
        Q_WUERTTEMBERG_45_BTB,
        { hinweis: "Teil 3.3 Pflege- und Betreuungseinrichtungen (BT-B) § 45 Abs. 2–4 AVR-Wü/I." },
      ),
      anlageGBtkTabelle,
      anlageGBtbTabelle,
    },
    urlaub: {
      erholungsurlaub5TageWoche: urlaub,
      zusatzurlaub: wertEintrag(
        { wechselschichtJeMonate: 2, schichtJeMonate: 4, deckelTage: 6, gesamtDeckelStandard: 35, gesamtDeckelAb50Lj: 36 },
        "objekt",
        Q_WUERTTEMBERG_27,
        { hinweis: "§ 27 Abs. 1 & 4 AVR-Wü/I (Gesamturlaubsdeckel gilt nicht für Abs. 1–2)." },
      ),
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

  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: { linearProzent: 4.0, einmalzahlungOkt2025Eur: 300 }, quelle: Q_ARKDH_DRS5_2025, hinweis: "ARK.DH Drs. 5/2025 (Art. 1 Nr. 5, Art. 2): Anlagen 2, 5, 8a, 9 & 10a +4,0 % ab 01.01.2026, Laufzeit mind. bis 30.06.2027." },
  ], stichtag, "entgeltrunde", "Folgebeschluss nach Mindestlaufzeit 30.06.2027 offen (fail-closed null).");

  const anlage2Tabelle = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: AVRKW_ANLAGE2_20260101, quelle: Q_ARKDH_DRS5_2025, hinweis: "Anlage 2 AVR.KW (Grundentgelte EG 1–13), gültig ab 01.01.2026 mind. bis 30.06.2027 (Drs. 5/2025 S. 6)." },
  ], stichtag, "tabelle_eur_je_monat", "Außerhalb Mindestlaufzeit 2026-01-01..2027-06-30 (fail-closed null).");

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
    entgeltrunde,
    anlage2Tabelle,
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
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: { linearProzent: 4.0, einmalzahlungOkt2025Eur: 300 }, quelle: Q_ARKDH_DRS4_2025, hinweis: "ARK.DH Drs. 4/2025 (Art. 1 Nr. 9, Art. 2): Anlagen 2 & 2A +4,0 % ab 01.01.2026, Laufzeit bis 30.06.2027. Hinweis: Drs. 19/2026 (Pflege P3–P12) gilt erst frühestens ab 01.07.2027." },
  ], stichtag, "entgeltrunde", "Folgebeschluss nach 30.06.2027 offen (fail-closed null).");

  const anlage2Tabelle = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: AVRHN_ANLAGE2_20260101, quelle: Q_ARKDH_DRS4_2025, hinweis: "Anlage 2 AVR.HN (E 1–E 14, Stufen 1–5 + LZ) ab 01.01.2026 mind. bis 30.06.2027 (bestätigt durch document/40276)." },
  ], stichtag, "tabelle_eur_je_monat", "Außerhalb Mindestlaufzeit 2026-01-01..2027-06-30 (fail-closed null).");

  const anlage2ATabelleAerzte = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: AVRHN_ANLAGE2A_20260101, quelle: Q_ARKDH_DRS4_2025, hinweis: "Anlage 2A AVR.HN (Ärzte A 1–A 4) ab 01.01.2026 mind. bis 30.06.2027 (bestätigt durch document/40276)." },
  ], stichtag, "tabelle_eur_je_monat", "Außerhalb Mindestlaufzeit 2026-01-01..2027-06-30 (fail-closed null).");

  const aerzteStundenentgelt = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-06-30", wert: AVRHN_AERZTE_STUNDENENTGELT_20260101, quelle: Q_ARKDH_DRS4_2025, hinweis: "§ 30 Abs. 5 AVR.HN (A 1–A 4) ab 01.01.2026 mind. bis 30.06.2027 (Drs. 4/2025 S. 2)." },
  ], stichtag, "eur_je_stunde", "Außerhalb Mindestlaufzeit 2026-01-01..2027-06-30 (fail-closed null).");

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
    entgeltrunde,
    anlage2Tabelle,
    anlage2ATabelleAerzte,
    aerzteStundenentgelt,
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
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 15, quelle: Q_KTD_AETV33, hinweis: "§ 12 Abs. 1 d KTD (ÄTV Nr. 33 S. 11; von E 8 Stufe 1 bzw. Anlage 5 Ä 1 Stufe 1)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 17.5, quelle: Q_KTD_AETV33, hinweis: "§ 12 Abs. 1 d KTD ab 01.04.2027 (ÄTV Nr. 33 S. 11)." },
  ], stichtag, "prozent_e8_stufe1", "Außerhalb Laufzeit ÄTV Nr. 31/33.");

  const sonntag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 40, quelle: Q_KTD_AETV33, hinweis: "§ 12 Abs. 1 a KTD bis 31.03.2027 (ÄTV Nr. 33 S. 11)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 50, quelle: Q_KTD_AETV33, hinweis: "§ 12 Abs. 1 a KTD ab 01.04.2027 (ÄTV Nr. 33 S. 11)." },
  ], stichtag, "prozent", "Außerhalb 2026-01-01..2027-12-31.");

  const schicht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 70, quelle: Q_KTD_AETV33, hinweis: "§ 13 Abs. 1 KTD bis 31.03.2027 (≥ 13 h Zeitspanne; ÄTV Nr. 33 S. 12)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 80, quelle: Q_KTD_AETV33, hinweis: "§ 13 Abs. 1 KTD ab 01.04.2027 (ÄTV Nr. 33 S. 12)." },
  ], stichtag, "eur_je_monat", "Außerhalb 2026-01-01..2027-12-31.");

  const wechselschicht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 120, quelle: Q_KTD_AETV33, hinweis: "§ 13 Abs. 2 KTD bis 31.03.2027 (≥ 3 Nachtschichten/Monat; ÄTV Nr. 33 S. 12)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 140, quelle: Q_KTD_AETV33, hinweis: "§ 13 Abs. 2 KTD ab 01.04.2027 (ÄTV Nr. 33 S. 12)." },
  ], stichtag, "eur_je_monat", "Außerhalb 2026-01-01..2027-12-31.");

  const bdFaktor = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2027-03-31", wert: 0.45, quelle: Q_KTD_AETV33, hinweis: "§ 11 Abs. 2 a KTD (außerhalb Krankenhäusern; ÄTV Nr. 33 S. 10)." },
    { gueltigAb: "2027-04-01", gueltigBis: "2027-12-31", wert: 0.5, quelle: Q_KTD_AETV33, hinweis: "§ 11 Abs. 2 a KTD ab 01.04.2027 (außerhalb Krankenhäusern; ÄTV Nr. 33 S. 10)." },
  ], stichtag, "faktor", "Außerhalb Laufzeit ÄTV Nr. 31/33.");

  const urlaub = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", wert: 30, quelle: Q_VKDN_NL6_2026, hinweis: "§ 19 Abs. 1 KTD a. F. bis 31.12.2026 (5-Tage-Woche: 30 Arbeitstage; bestätigt durch VKDN Newsletter 6-2026 S. 3, 7, 9, ÄTV Nr. 33 § 1 Nr. 3: „30“ durch „31“ ersetzt; gilt bei Wahlrecht nach Protokollnotiz § 23 fort)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 31, quelle: Q_KTD_AETV33, hinweis: "§ 19 Abs. 1 KTD ab 01.01.2027 (5-Tage-Woche; Wahlrecht nach Protokollnotiz § 23 beachten)." },
  ], stichtag, "arbeitstage_je_jahr", "Vor 2026-01-01 nicht gesondert in Q_VKDN_NL6_2026 ausgewiesen (fail-closed null).");

  const stundenHinweis = "Unverbindliche VKDN-Hilfstabelle („Diese Tabelle ist nicht Bestandteil des KTD (ohne Gewähr).“); KTD ÄTV Nr. 33.";
  const stundenAbteilung1 = stichtagAuswahl([
    {
      gueltigAb: "2025-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        teiler: 169.58,
        zeilen: {
          E1: [14.10, 14.59, 15.10, 16.10, null],
          E2: [14.59, 15.30, 16.41, 17.58, null],
          E3: [15.59, 16.41, 17.58, 19.39, 19.66],
          E4: [17.58, 18.68, 19.67, 21.16, 21.46],
          E5: [18.68, 19.67, 20.68, 22.20, 22.51],
          E6: [19.67, 20.39, 21.47, 23.25, 23.67],
          E7: [20.68, 21.97, 22.66, 24.75, 25.20],
          E8: [22.61, 23.91, 25.69, 28.29, 28.79],
          E9: [24.40, 25.99, 27.20, 29.30, 29.83],
          E10: [26.20, 27.99, 29.77, 32.37, 32.95],
          E11: [28.79, 31.29, 34.36, 36.45, 37.10],
          E12: [31.60, 34.36, 38.15, 41.54, 42.29],
          E13: [34.36, 37.93, 41.54, 46.11, 46.93],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 1, gedr. S. 68 / PDF S. 74 (01.01.2025–28.02.2026). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2027-03-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          E1: [14.52, 15.03, 15.55, 16.58, 16.88],
          E2: [15.03, 15.76, 16.89, 18.11, 18.44],
          E3: [16.06, 16.89, 18.11, 19.97, 20.25],
          E4: [18.11, 19.24, 20.26, 21.80, 22.10],
          E5: [19.24, 20.26, 21.30, 22.87, 23.19],
          E6: [20.26, 21.00, 22.11, 23.94, 24.38],
          E7: [21.30, 22.63, 23.34, 25.49, 25.96],
          E8: [23.29, 24.63, 26.46, 29.14, 29.66],
          E9: [25.13, 26.77, 28.01, 30.18, 30.73],
          E10: [26.98, 28.83, 30.66, 33.34, 33.94],
          E11: [29.65, 32.23, 35.39, 37.54, 38.22],
          E12: [32.55, 35.39, 39.29, 42.79, 43.56],
          E13: [35.39, 39.07, 42.79, 47.49, 48.34],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 1, gedr. S. 69 / PDF S. 75 (01.03.2026–31.03.2027). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2027-04-01",
      gueltigBis: "2027-12-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          E1: [14.81, 15.33, 15.86, 16.91, 17.21],
          E2: [15.33, 16.07, 17.23, 18.47, 18.81],
          E3: [16.38, 17.23, 18.47, 20.37, 20.66],
          E4: [18.47, 19.62, 20.66, 22.24, 22.54],
          E5: [19.62, 20.66, 21.72, 23.33, 23.66],
          E6: [20.66, 21.42, 22.56, 24.42, 24.87],
          E7: [21.72, 23.09, 23.81, 26.00, 26.48],
          E8: [23.75, 25.13, 26.99, 29.72, 30.25],
          E9: [25.63, 27.31, 28.57, 30.78, 31.34],
          E10: [27.53, 29.41, 31.28, 34.01, 34.62],
          E11: [30.25, 32.87, 36.10, 38.29, 38.98],
          E12: [33.19, 36.10, 40.08, 43.64, 44.43],
          E13: [36.10, 39.85, 43.64, 48.44, 49.31],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 1, gedr. S. 70 / PDF S. 76 (ab 01.04.2027). ${stundenHinweis}`,
    },
  ], stichtag, "eur_je_stunde_tabelle", "Abt. 1 außerhalb 2025-01-01..2027-12-31 (fail-closed null).");

  const stundenAbteilung2 = stichtagAuswahl([
    {
      gueltigAb: "2025-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        teiler: 169.58,
        zeilen: {
          ES3: [15.59, 16.41, 17.58, 19.39, 19.66],
          ES4: [17.00, 18.20, 19.21, 20.78, 21.08],
          ES5: [18.68, 19.80, 20.82, 22.42, 22.73],
          ES8: [21.64, 23.46, 24.73, 26.51, 27.10],
          ES9: [22.61, 24.45, 26.26, 28.29, 28.89],
          ES10: [24.40, 26.58, 27.80, 29.30, 29.97],
          ES11: [26.20, 28.62, 30.44, 32.37, 33.09],
          ES12: [28.79, 32.00, 35.14, 36.45, 37.26],
          ES13: [31.60, 34.36, 38.15, 41.54, 42.29],
          ES14: [34.36, 37.93, 41.54, 46.11, 46.93],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 2, gedr. S. 71 / PDF S. 77 (01.01.2025–28.02.2026). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2027-03-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          ES3: [16.06, 16.89, 18.11, 19.97, 20.25],
          ES4: [17.50, 18.75, 19.79, 21.41, 21.71],
          ES5: [19.24, 20.40, 21.44, 23.09, 23.42],
          ES8: [22.28, 24.17, 25.47, 27.31, 27.92],
          ES9: [23.29, 25.18, 27.05, 29.14, 29.76],
          ES10: [25.13, 27.37, 28.64, 30.18, 30.86],
          ES11: [26.98, 29.48, 31.35, 33.34, 34.08],
          ES12: [29.65, 32.96, 36.20, 37.54, 38.38],
          ES13: [32.55, 35.39, 39.29, 42.79, 43.56],
          ES14: [35.39, 39.07, 42.79, 47.49, 48.34],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 2, gedr. S. 72 / PDF S. 78 (01.03.2026–31.03.2027). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2027-04-01",
      gueltigBis: "2027-12-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          ES3: [16.38, 17.23, 18.47, 20.37, 20.66],
          ES4: [17.85, 19.12, 20.19, 21.84, 22.15],
          ES5: [19.62, 20.80, 21.87, 23.55, 23.88],
          ES8: [22.73, 24.65, 25.98, 27.86, 28.48],
          ES9: [23.75, 25.68, 27.59, 29.72, 30.36],
          ES10: [25.63, 27.92, 29.21, 30.78, 31.48],
          ES11: [27.53, 30.07, 31.98, 34.01, 34.76],
          ES12: [30.25, 33.62, 36.92, 38.29, 39.14],
          ES13: [33.19, 36.10, 40.08, 43.64, 44.43],
          ES14: [36.10, 39.85, 43.64, 48.44, 49.31],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 2, gedr. S. 73 / PDF S. 79 (ab 01.04.2027). ${stundenHinweis}`,
    },
  ], stichtag, "eur_je_stunde_tabelle", "Abt. 2 außerhalb 2025-01-01..2027-12-31 (fail-closed null).");

  const stundenAbteilung3 = stichtagAuswahl([
    {
      gueltigAb: "2025-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        teiler: 169.58,
        zeilen: {
          EP3: [16.35, 16.88, 18.10, 19.96, 20.23],
          EP3b: [17.21, 18.34, 19.36, 20.89, 21.20],
          EP4: [18.10, 19.22, 20.24, 21.78, 22.08],
          EP5: [19.22, 20.24, 21.28, 22.84, 23.16],
          EP6: [20.24, 20.98, 22.09, 23.93, 24.35],
          EP7: [21.28, 22.61, 23.67, 25.47, 25.93],
          EP8: [21.94, 23.28, 24.36, 26.68, 27.16],
          EP9: [22.60, 23.94, 25.40, 27.89, 28.40],
          EP10: [23.26, 24.61, 26.83, 29.11, 29.63],
          EP11: [25.11, 26.75, 27.99, 30.16, 30.70],
          EP12: [26.97, 28.81, 30.64, 33.31, 33.92],
          EP13: [29.63, 32.20, 35.36, 37.51, 38.18],
          EP14: [34.36, 37.93, 41.54, 46.11, 46.93],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 3, gedr. S. 74 / PDF S. 80 (01.01.2025–28.02.2026). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2027-03-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          EP3: [16.84, 17.38, 18.64, 20.56, 20.84],
          EP3b: [17.73, 18.89, 19.94, 21.52, 21.84],
          EP4: [18.64, 19.80, 20.85, 22.43, 22.74],
          EP5: [19.80, 20.85, 21.92, 23.52, 23.85],
          EP6: [20.85, 21.61, 22.75, 24.65, 25.09],
          EP7: [21.92, 23.29, 24.38, 26.24, 26.71],
          EP8: [22.60, 23.97, 25.09, 27.48, 27.97],
          EP9: [23.28, 24.66, 26.16, 28.73, 29.25],
          EP10: [23.96, 25.34, 27.64, 29.98, 30.52],
          EP11: [25.87, 27.55, 28.82, 31.06, 31.62],
          EP12: [27.77, 29.67, 31.56, 34.30, 34.94],
          EP13: [30.52, 33.17, 36.42, 38.64, 39.32],
          EP14: [35.39, 39.07, 42.79, 47.49, 48.34],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 3, gedr. S. 75 / PDF S. 81 (01.03.2026–31.03.2027). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2027-04-01",
      gueltigBis: "2027-12-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          EP3: [17.18, 17.73, 19.01, 20.97, 21.26],
          EP3b: [18.09, 19.27, 20.34, 21.95, 22.27],
          EP4: [19.01, 20.20, 21.27, 22.88, 23.20],
          EP5: [20.20, 21.27, 22.36, 23.99, 24.33],
          EP6: [21.27, 22.04, 23.20, 25.14, 25.59],
          EP7: [22.36, 23.75, 24.87, 26.77, 27.24],
          EP8: [23.06, 24.45, 25.59, 28.03, 28.54],
          EP9: [23.75, 25.16, 26.68, 29.30, 29.83],
          EP10: [24.44, 25.85, 28.19, 30.58, 31.13],
          EP11: [26.39, 28.10, 29.40, 31.68, 32.25],
          EP12: [28.33, 30.27, 32.19, 34.99, 35.64],
          EP13: [31.13, 33.84, 37.15, 39.41, 40.10],
          EP14: [36.10, 39.85, 43.64, 48.44, 49.31],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 3, gedr. S. 76 / PDF S. 82 (ab 01.04.2027). ${stundenHinweis}`,
    },
  ], stichtag, "eur_je_stunde_tabelle", "Abt. 3 außerhalb 2025-01-01..2027-12-31 (fail-closed null).");

  const stundenAbteilung4 = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        teiler: 169.58,
        zeilen: {
          EK3: [15.89, 16.41, 17.58, 19.39, 19.66],
          EK4: [16.99, 18.09, 19.08, 20.57, 20.87],
          EK5: [18.68, 19.67, 20.68, 22.20, 22.51],
          EK6: [19.67, 20.39, 21.47, 23.25, 23.67],
          EK7: [20.68, 21.97, 23.00, 24.75, 25.20],
          EK8: [21.32, 22.62, 23.68, 25.92, 26.39],
          EK9: [21.97, 23.26, 24.68, 27.10, 27.60],
          EK10: [22.61, 24.27, 26.07, 28.29, 28.79],
          EK11: [23.50, 24.96, 26.45, 28.79, 29.31],
          EK12: [24.40, 25.99, 27.20, 29.30, 29.83],
          EK13: [25.30, 27.00, 28.49, 30.85, 31.40],
          EK14: [26.20, 27.99, 29.77, 32.37, 32.96],
          EK15: [28.36, 30.15, 31.94, 34.53, 35.12],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 4, gedr. S. 77 / PDF S. 83 (01.01.2026–28.02.2026). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2027-03-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          EK3: [16.37, 16.89, 18.11, 19.97, 20.25],
          EK4: [17.50, 18.63, 19.65, 21.19, 21.49],
          EK5: [19.24, 20.26, 21.30, 22.87, 23.19],
          EK6: [20.26, 21.00, 22.11, 23.94, 24.38],
          EK7: [21.30, 22.63, 23.69, 25.49, 25.96],
          EK8: [21.95, 23.30, 24.38, 26.70, 27.18],
          EK9: [22.63, 23.96, 25.42, 27.92, 28.42],
          EK10: [23.29, 25.00, 26.85, 29.14, 29.65],
          EK11: [24.21, 25.70, 27.24, 29.66, 30.19],
          EK12: [25.13, 26.77, 28.01, 30.18, 30.73],
          EK13: [26.06, 27.80, 29.34, 31.77, 32.34],
          EK14: [26.98, 28.83, 30.66, 33.34, 33.95],
          EK15: [29.21, 31.05, 32.89, 35.56, 36.18],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 4, gedr. S. 78 / PDF S. 84 (01.03.2026–31.03.2027). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2027-04-01",
      gueltigBis: "2027-12-31",
      wert: {
        teiler: 169.58,
        zeilen: {
          EK3: [16.70, 17.23, 18.47, 20.37, 20.66],
          EK4: [17.85, 19.00, 20.04, 21.62, 21.92],
          EK5: [19.62, 20.66, 21.72, 23.33, 23.66],
          EK6: [20.66, 21.42, 22.56, 24.42, 24.87],
          EK7: [21.72, 23.09, 24.16, 26.00, 26.48],
          EK8: [22.39, 23.76, 24.87, 27.24, 27.73],
          EK9: [23.08, 24.44, 25.93, 28.48, 28.99],
          EK10: [23.75, 25.50, 27.39, 29.72, 30.25],
          EK11: [24.69, 26.22, 27.79, 30.25, 30.79],
          EK12: [25.63, 27.31, 28.57, 30.78, 31.34],
          EK13: [26.58, 28.36, 29.93, 32.41, 32.99],
          EK14: [27.53, 29.41, 31.28, 34.01, 34.63],
          EK15: [29.79, 31.67, 33.55, 36.28, 36.90],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 4, gedr. S. 79 / PDF S. 85 (ab 01.04.2027). ${stundenHinweis}`,
    },
  ], stichtag, "eur_je_stunde_tabelle", "Abt. 4 außerhalb 2026-01-01..2027-12-31 (fail-closed null).");

  const stundenAbteilung5Aerzte = stichtagAuswahl([
    {
      gueltigAb: "2025-08-01",
      gueltigBis: "2026-05-31",
      wert: {
        teiler: 173.93,
        zeilen: {
          A1: [32.24, 34.07, 35.39, 37.65, 40.35, 41.45],
          A2: [42.57, 46.14, 49.28, 51.10, 52.89, 54.68],
          A3: [53.32, 56.45, 60.94, null, null, null],
          A4: [62.73, 67.21, null, null, null, null],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 5 (Ärztinnen), gedr. S. 80 / PDF S. 86 (01.08.2025–31.05.2026). ${stundenHinweis}`,
    },
    {
      gueltigAb: "2026-06-01",
      gueltigBis: "2027-12-31",
      wert: {
        teiler: 173.93,
        zeilen: {
          A1: [32.89, 34.76, 36.10, 38.40, 41.15, 42.28],
          A2: [43.42, 47.06, 50.26, 52.12, 53.95, 55.77],
          A3: [54.38, 57.58, 62.16, null, null, null],
          A4: [63.98, 68.56, null, null, null, null],
        },
      },
      quelle: Q_KTD_AETV33,
      hinweis: `Abt. 5 (Ärztinnen), gedr. S. 81 / PDF S. 87 (ab 01.06.2026). ${stundenHinweis}`,
    },
  ], stichtag, "eur_je_stunde_tabelle", "Abt. 5 außerhalb 2025-08-01..2027-12-31 (fail-closed null).");

  return {
    region: "ktd-nord",
    name: "KTD — Kirchlicher Tarifvertrag Diakonie (Norddeutschland / VKDN)",
    regelwerkTyp: "ktd_eigenstaendig",
    anwendungsbereich: "Eigenständiger Gewerkschaftstarifvertrag (kein AVR.DD!) für VKDN-Mitglieder (Schleswig-Holstein, Hamburg, Nordkirche).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_KTD_AETV33.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    stundenentgelttabellen: {
      abteilung1: stundenAbteilung1,
      abteilung2: stundenAbteilung2,
      abteilung3: stundenAbteilung3,
      abteilung4: stundenAbteilung4,
      abteilung5Aerzte: stundenAbteilung5Aerzte,
    },
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(39, "stunden_je_woche", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 1 Satz 1 KTD (Teiler 1/169,58 laut § 14 Abs. 4 Satz 3)." }),
      tagesstundenDurchschnitt: wertEintrag(7.8, "stunden_je_tag", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 4 Satz 1 KTD." }),
      ausgleichszeitraum: wertEintrag("kalenderhalbjahr", "zeitraum", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 1 Satz 2 KTD (Schulen/KiTas per DV 1 Jahr mit 35 % Überstundenzuschlag, § 5 Abs. 11)." }),
      freieTagePro14Tage: wertEintrag(4, "tage_je_14_tage", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 5 KTD (davon 2 zusammenhängend)." }),
      freieSonntageProMonatSoll: wertEintrag(2, "sonntage_je_monat", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 5 KTD." }),
      maxWochenstunden4WochenSchnitt: wertEintrag(48, "stunden_je_woche", Q_KTD_AETV33, { hinweis: "§ 5 Abs. 6 KTD." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: offenerWert(
        "stunden",
        "Keine abweichende Ruhezeit im KTD-Manteltext (ÄTV Nr. 33); § 5 ArbZG (11 h) gilt.",
        null,
        {
          wert: 11,
          einheit: "stunden",
          norm: "§ 5 Abs. 1 ArbZG",
          quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__5.html",
          hinweis: "Gesetzlicher Geltungswert 11 h (keine abweichende Ruhezeit im KTD-Manteltext ÄTV Nr. 33).",
        },
      ),
    },
    nachtfenster: {
      von: wertEintrag("20:00", "uhrzeit", Q_KTD_AETV33, { hinweis: "§ 12 Abs. 1 d KTD (ÄTV Nr. 33 S. 11)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_KTD_AETV33),
    },
    zuschlaege: {
      nacht,
      sonntag,
      ueberstunden: wertEintrag(17.5, "prozent", Q_KTD_AETV33, { hinweis: "§ 12 Abs. 1 e–f KTD (nicht bis Ende 1./2. Kalenderhalbjahr ausgeglichen; 35 % bei 1-Jahres-Ausgleich nach § 5 Abs. 11)." }),
      feiertag: wertEintrag(45, "prozent", Q_KTD_AETV33, { hinweis: "§ 12 Abs. 1 b KTD (gesetzliche Feiertage)." }),
      feiertagAmSonntag: wertEintrag(50, "prozent", Q_KTD_AETV33, { hinweis: "§ 12 Abs. 1 c KTD." }),
      einspringzuschlag: wertEintrag({ moBisFrEur: 50, weFeiertagNachtEur: 75, vorlaufStunden: 48 }, "eur_je_dienst", Q_KTD_AETV33, { hinweis: "§ 12a Abs. 1 KTD (freiwillige Übernahme/Verlängerung ≥ 3 h)." }),
      samstag: offenerWert("prozent", "Kein Samstagszuschlag in § 12 KTD (ÄTV Nr. 33)."),
    },
    schichtzulagen: {
      wechselschichtMonat: wechselschicht,
      schichtMonat: schicht,
    },
    bereitschaftUndRufbereitschaft: {
      bdFaktorAusserhalbKrankenhaus: bdFaktor,
      bdStufenKrankenhausNichtAerztlich: wertEintrag(
        [
          { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 30, faktor: 0.50 },
          { stufe: "II", einsatzanteilVon: 30, einsatzanteilBis: 49, faktor: 0.85 },
        ],
        "faktor_staffel",
        Q_KTD_AETV33,
        { hinweis: "§ 11 Abs. 2 b KTD; max. 10 (I) / 8 (II) Dienste/Monat; max. 18 h (I) / 13 h (II); Opt-out 58 h (I) / 54 h (II)." },
      ),
      rufbereitschaft: wertEintrag({ faktor: 0.10, einsatzFaktor: 1.30, garantieStundenAusserhalb: 3, maxDiensteMonat: 15 }, "objekt", Q_KTD_AETV33, { hinweis: "§ 11a Abs. 2 KTD (ÄTV Nr. 33 S. 11)." }),
    },
    urlaub: {
      erholungsurlaub5TageWoche: urlaub,
      zusatzurlaubNachtStaffel: wertEintrag(
        [
          { abStunden: 220, tage: 2 },
          { abStunden: 330, tage: 3 },
          { abStunden: 450, tage: 4 },
        ],
        "tage_je_jahr",
        Q_KTD_AETV33,
        { hinweis: "§ 20 KTD (ÄTV Nr. 33 S. 17)." },
      ),
      treueurlaubAb25Jahren: wertEintrag(1, "arbeitstage_je_jahr", Q_KTD_AETV33, { hinweis: "§ 23 KTD." }),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueTvDnNiedersachsen(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: "2026-12-31", wert: { linearProzent: 2.8, einmalzahlungEur: 175 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV vom 02.12.2025, Teil B III Nr. 1 S. 46 (+2,8 % ab 01.03.2026); 175 € Einmalzahlung (Vollzeit) gemäß DDN-Mitteilung vom 03.12.2025." },
    { gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", wert: { linearProzent: 1.0 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV vom 02.12.2025, Teil B III Nr. 1 S. 46 (+1,0 % ab 01.01.2027)." },
    { gueltigAb: "2027-07-01", gueltigBis: "2027-12-31", wert: { linearProzent: 2.7 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV vom 02.12.2025, Teil B III Nr. 1 S. 47 (+2,7 % ab 01.07.2027; Laufzeit bis 31.12.2027)." },
  ], stichtag, "entgeltrunde", "E-Gruppen außerhalb Laufzeit 12. ÄTV (01.03.2026–31.12.2027).");

  const aerzteEntgeltrunde = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-06-30", wert: { linearProzent: 2.0 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV Teil B III Nr. 3 S. 48 (A I–IV ab 01.01.2026: +2,0 % nach anteiliger JSZ-Einrechnung, vgl. DDN-Mitteilung 03.12.2025)." },
    { gueltigAb: "2026-07-01", gueltigBis: "2026-12-31", wert: { linearProzent: 2.0 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV Teil B III Nr. 3 S. 48 (A I–IV ab 01.07.2026: +2,0 %)." },
    { gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", wert: { linearProzent: 1.0 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV Teil B III Nr. 3 S. 48 (A I–IV ab 01.01.2027: +1,0 %)." },
    { gueltigAb: "2027-07-01", gueltigBis: "2027-12-31", wert: { linearProzent: 2.9 }, quelle: Q_TVDN_12, hinweis: "12. ÄTV Teil B III Nr. 3 S. 49 (A I–IV ab 01.07.2027: +2,9 %; Laufzeit bis 31.12.2027)." },
  ], stichtag, "entgeltrunde_aerzte", "Ärztinnen/Ärzte (A I–IV) außerhalb Laufzeit 12. ÄTV (01.01.2026–31.12.2027).");

  const einmalzahlung2026 = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: "2026-12-31", wert: 175, quelle: Q_DDN_EINIGUNG_20251203, hinweis: "175 € Einmalzahlung (Vollzeit, Teilzeit anteilig) gemäß DDN-Mitteilung vom 03.12.2025 (eigenständiger TV Einmalzahlung 2026, nicht im Manteltext)." },
  ], stichtag, "eur_einmalig", "Außerhalb Einmalzahlungszeitraum 2026-03-01..2026-12-31 (fail-closed null).");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: "2025-09-01", gueltigBis: "2026-02-28", wert: { spanne18h: 46.02, spanne13h: 35.79 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 3 TV DN bis 28.02.2026 (durchgeschriebene Fassung ab 01.09.2025)." },
    { gueltigAb: "2026-03-01", gueltigBis: "2026-12-31", wert: { spanne18h: 145, spanne13h: 75, geteilteDienste: 50, teilzeitMin: 50 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 3 TV DN ab 01.03.2026 (12. ÄTV S. 13)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: { spanne18h: 180, spanne13h: 110, geteilteDienste: 50, teilzeitMin: 50 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 3 TV DN ab 01.01.2027 (12. ÄTV S. 13)." },
  ], stichtag, "eur_je_monat", "Vor 2025-09-01 nicht in Q_TVDN_12 enthalten (fail-closed null).");

  const sonntag = stichtagAuswahl([
    { gueltigAb: "2025-09-01", gueltigBis: "2026-12-31", wert: 25, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. b TV DN bis 31.12.2026 (durchgeschriebene Fassung ab 01.09.2025)." },
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 30, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. b TV DN ab 01.01.2027 (12. ÄTV S. 13)." },
  ], stichtag, "prozent", "Vor 2025-09-01 nicht in Q_TVDN_12 enthalten (fail-closed null).");

  const nacht = stichtagAuswahl([
    { gueltigAb: "2025-09-01", gueltigBis: "2026-02-28", wert: { krankenhaeuser: 25, sonstige: 20 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. d TV DN bis 28.02.2026 (22:00–06:00 Uhr; durchgeschriebene Fassung ab 01.09.2025)." },
    { gueltigAb: "2026-03-01", gueltigBis: "2026-12-31", wert: { krankenhaeuser: 27.5, sonstige: 25 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. d TV DN ab 01.03.2026 (12. ÄTV S. 14)." },
    { gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", wert: { krankenhaeuser: 27.5, sonstige: 27.5 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. d TV DN ab 01.01.2027 (12. ÄTV S. 14)." },
    { gueltigAb: "2027-07-01", gueltigBis: null, wert: { krankenhaeuser: 30, sonstige: 30 }, quelle: Q_TVDN_12, hinweis: "§ 17 Abs. 5 Buchst. d TV DN ab 01.07.2027 (12. ÄTV S. 14)." },
  ], stichtag, "prozent_staffel", "Vor 2025-09-01 nicht in Q_TVDN_12 enthalten (fail-closed null).");

  const vertretungszuschlaege = stichtagAuswahl([
    {
      gueltigAb: "2026-03-01",
      gueltigBis: null,
      wert: {
        freiUnter48h: { moFr6Bis22: 100, sonstUndFeiertag: 120 },
        frei48Bis96h: { moFr6Bis22: 50, sonstUndFeiertag: 60 },
        dienstwechselUnter48h: { moFr6Bis22: 50, sonstUndFeiertag: 60 },
      },
      quelle: Q_TVDN_12,
      hinweis: "§ 17 Abs. 1 TV DN ab 01.03.2026 (freiwillig, 12. ÄTV S. 12–13).",
    },
  ], stichtag, "eur_je_dienst", "Vor 2026-03-01 nicht in der §-17-Fassung ab 01.03.2026 ausgewiesen (fail-closed null).");

  const stundenZeitzuschlaege1a = stichtagAuswahl([
    {
      gueltigAb: "2025-02-01",
      gueltigBis: "2025-12-31",
      wert: {
        sonntagProzent: 25,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: null,
        nachtNiedrigProzent: 20,
        nachtHochProzent: 25,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 60.23, sonntag: 15.06, wochenfeiertag: 21.08, vorfest24Und31Dez: null, nachtNiedrig: 12.05, nachtHoch: 15.06, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: null },
          { eg: "A III", stundenentgelt: 54.58, sonntag: 13.65, wochenfeiertag: 19.10, vorfest24Und31Dez: null, nachtNiedrig: 10.92, nachtHoch: 13.65, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: null },
          { eg: "A II", stundenentgelt: 44.06, sonntag: 11.02, wochenfeiertag: 15.42, vorfest24Und31Dez: null, nachtNiedrig: 8.81, nachtHoch: 11.02, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: null },
          { eg: "A I", stundenentgelt: 31.54, sonntag: 7.89, wochenfeiertag: 11.04, vorfest24Und31Dez: null, nachtNiedrig: 6.31, nachtHoch: 7.89, bereitschaftZuschlag: 4.73, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 44.58, sonntag: 11.15, wochenfeiertag: 15.60, vorfest24Und31Dez: null, nachtNiedrig: 8.92, nachtHoch: 11.15, bereitschaftZuschlag: 6.69, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 39.91, sonntag: 9.98, wochenfeiertag: 13.97, vorfest24Und31Dez: null, nachtNiedrig: 7.98, nachtHoch: 9.98, bereitschaftZuschlag: 5.99, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 35.24, sonntag: 8.81, wochenfeiertag: 12.33, vorfest24Und31Dez: null, nachtNiedrig: 7.05, nachtHoch: 8.81, bereitschaftZuschlag: 5.29, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 31.50, sonntag: 7.88, wochenfeiertag: 11.03, vorfest24Und31Dez: null, nachtNiedrig: 6.30, nachtHoch: 7.88, bereitschaftZuschlag: 4.73, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 29.16, sonntag: 7.29, wochenfeiertag: 10.21, vorfest24Und31Dez: null, nachtNiedrig: 5.83, nachtHoch: 7.29, bereitschaftZuschlag: 4.37, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 25.89, sonntag: 6.47, wochenfeiertag: 9.06, vorfest24Und31Dez: null, nachtNiedrig: 5.18, nachtHoch: 6.47, bereitschaftZuschlag: 3.88, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 23.44, sonntag: 5.86, wochenfeiertag: 8.20, vorfest24Und31Dez: null, nachtNiedrig: 4.69, nachtHoch: 5.86, bereitschaftZuschlag: 3.52, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 22.62, sonntag: 5.66, wochenfeiertag: 7.92, vorfest24Und31Dez: null, nachtNiedrig: 4.52, nachtHoch: 5.66, bereitschaftZuschlag: 3.39, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 22.02, sonntag: 5.51, wochenfeiertag: 7.71, vorfest24Und31Dez: null, nachtNiedrig: 4.40, nachtHoch: 5.51, bereitschaftZuschlag: 3.30, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 21.39, sonntag: 5.35, wochenfeiertag: 7.49, vorfest24Und31Dez: null, nachtNiedrig: 4.28, nachtHoch: 5.35, bereitschaftZuschlag: 3.21, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 19.89, sonntag: 4.97, wochenfeiertag: 6.96, vorfest24Und31Dez: null, nachtNiedrig: 3.98, nachtHoch: 4.97, bereitschaftZuschlag: 2.98, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 19.07, sonntag: 4.77, wochenfeiertag: 6.67, vorfest24Und31Dez: null, nachtNiedrig: 3.81, nachtHoch: 4.77, bereitschaftZuschlag: 2.86, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 17.62, sonntag: 4.41, wochenfeiertag: 6.17, vorfest24Und31Dez: null, nachtNiedrig: 3.52, nachtHoch: 4.41, bereitschaftZuschlag: 2.64, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 15.03, sonntag: 3.76, wochenfeiertag: 5.26, vorfest24Und31Dez: null, nachtNiedrig: 3.01, nachtHoch: 3.76, bereitschaftZuschlag: 2.25, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 50), gültig ab 01.02.2025.",
    },
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        sonntagProzent: 25,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: 25,
        nachtNiedrigProzent: 20,
        nachtHochProzent: 25,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 63.87, sonntag: 15.97, wochenfeiertag: 22.35, vorfest24Und31Dez: 15.97, nachtNiedrig: 12.77, nachtHoch: 15.97, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: 60.23 },
          { eg: "A III", stundenentgelt: 57.88, sonntag: 14.47, wochenfeiertag: 20.26, vorfest24Und31Dez: 14.47, nachtNiedrig: 11.58, nachtHoch: 14.47, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: 54.58 },
          { eg: "A II", stundenentgelt: 46.72, sonntag: 11.68, wochenfeiertag: 16.35, vorfest24Und31Dez: 11.68, nachtNiedrig: 9.34, nachtHoch: 11.68, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: 44.06 },
          { eg: "A I", stundenentgelt: 33.45, sonntag: 8.36, wochenfeiertag: 11.71, vorfest24Und31Dez: 8.36, nachtNiedrig: 6.69, nachtHoch: 8.36, bereitschaftZuschlag: 5.02, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 44.58, sonntag: 11.15, wochenfeiertag: 15.61, vorfest24Und31Dez: 11.15, nachtNiedrig: 8.92, nachtHoch: 11.15, bereitschaftZuschlag: 6.69, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 39.91, sonntag: 9.98, wochenfeiertag: 13.97, vorfest24Und31Dez: 9.98, nachtNiedrig: 7.99, nachtHoch: 9.98, bereitschaftZuschlag: 5.99, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 35.24, sonntag: 8.81, wochenfeiertag: 12.34, vorfest24Und31Dez: 8.81, nachtNiedrig: 7.05, nachtHoch: 8.81, bereitschaftZuschlag: 5.29, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 31.50, sonntag: 7.88, wochenfeiertag: 11.03, vorfest24Und31Dez: 7.88, nachtNiedrig: 6.30, nachtHoch: 7.88, bereitschaftZuschlag: 4.73, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 29.16, sonntag: 7.29, wochenfeiertag: 10.21, vorfest24Und31Dez: 7.29, nachtNiedrig: 5.84, nachtHoch: 7.29, bereitschaftZuschlag: 4.38, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 25.89, sonntag: 6.48, wochenfeiertag: 9.07, vorfest24Und31Dez: 6.48, nachtNiedrig: 5.18, nachtHoch: 6.48, bereitschaftZuschlag: 3.89, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 23.44, sonntag: 5.86, wochenfeiertag: 8.21, vorfest24Und31Dez: 5.86, nachtNiedrig: 4.69, nachtHoch: 5.86, bereitschaftZuschlag: 3.52, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 22.62, sonntag: 5.66, wochenfeiertag: 7.92, vorfest24Und31Dez: 5.66, nachtNiedrig: 4.53, nachtHoch: 5.66, bereitschaftZuschlag: 3.40, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 22.02, sonntag: 5.51, wochenfeiertag: 7.71, vorfest24Und31Dez: 5.51, nachtNiedrig: 4.41, nachtHoch: 5.51, bereitschaftZuschlag: 3.31, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 21.39, sonntag: 5.35, wochenfeiertag: 7.49, vorfest24Und31Dez: 5.35, nachtNiedrig: 4.28, nachtHoch: 5.35, bereitschaftZuschlag: 3.21, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 19.89, sonntag: 4.98, wochenfeiertag: 6.97, vorfest24Und31Dez: 4.98, nachtNiedrig: 3.98, nachtHoch: 4.98, bereitschaftZuschlag: 2.99, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 19.07, sonntag: 4.77, wochenfeiertag: 6.68, vorfest24Und31Dez: 4.77, nachtNiedrig: 3.82, nachtHoch: 4.77, bereitschaftZuschlag: 2.87, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 17.62, sonntag: 4.41, wochenfeiertag: 6.17, vorfest24Und31Dez: 4.41, nachtNiedrig: 3.53, nachtHoch: 4.41, bereitschaftZuschlag: 2.65, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 15.03, sonntag: 3.76, wochenfeiertag: 5.27, vorfest24Und31Dez: 3.76, nachtNiedrig: 3.01, nachtHoch: 3.76, bereitschaftZuschlag: 2.26, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 50), gültig ab 01.01.2026; Spalte Sonntag gilt lt. Tabellenkopf auch für 24. und 31.12. (25 %).",
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2026-06-30",
      wert: {
        sonntagProzent: 25,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: 25,
        nachtNiedrigProzent: 25,
        nachtHochProzent: 27.5,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 63.87, sonntag: 15.97, wochenfeiertag: 22.35, vorfest24Und31Dez: 15.97, nachtNiedrig: 15.97, nachtHoch: 17.56, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: 60.23 },
          { eg: "A III", stundenentgelt: 57.88, sonntag: 14.47, wochenfeiertag: 20.26, vorfest24Und31Dez: 14.47, nachtNiedrig: 14.47, nachtHoch: 15.92, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: 54.58 },
          { eg: "A II", stundenentgelt: 46.72, sonntag: 11.68, wochenfeiertag: 16.35, vorfest24Und31Dez: 11.68, nachtNiedrig: 11.68, nachtHoch: 12.85, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: 44.06 },
          { eg: "A I", stundenentgelt: 33.45, sonntag: 8.36, wochenfeiertag: 11.71, vorfest24Und31Dez: 8.36, nachtNiedrig: 8.36, nachtHoch: 9.20, bereitschaftZuschlag: 5.02, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 45.83, sonntag: 11.46, wochenfeiertag: 16.04, vorfest24Und31Dez: 11.46, nachtNiedrig: 11.46, nachtHoch: 12.60, bereitschaftZuschlag: 6.87, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 41.03, sonntag: 10.26, wochenfeiertag: 14.36, vorfest24Und31Dez: 10.26, nachtNiedrig: 10.26, nachtHoch: 11.28, bereitschaftZuschlag: 6.15, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 36.22, sonntag: 9.06, wochenfeiertag: 12.68, vorfest24Und31Dez: 9.06, nachtNiedrig: 9.06, nachtHoch: 9.96, bereitschaftZuschlag: 5.43, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 32.38, sonntag: 8.10, wochenfeiertag: 11.33, vorfest24Und31Dez: 8.10, nachtNiedrig: 8.10, nachtHoch: 8.90, bereitschaftZuschlag: 4.86, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 29.98, sonntag: 7.50, wochenfeiertag: 10.49, vorfest24Und31Dez: 7.50, nachtNiedrig: 7.50, nachtHoch: 8.24, bereitschaftZuschlag: 4.50, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 26.62, sonntag: 6.66, wochenfeiertag: 9.32, vorfest24Und31Dez: 6.66, nachtNiedrig: 6.66, nachtHoch: 7.32, bereitschaftZuschlag: 3.99, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 24.10, sonntag: 6.03, wochenfeiertag: 8.44, vorfest24Und31Dez: 6.03, nachtNiedrig: 6.03, nachtHoch: 6.63, bereitschaftZuschlag: 3.62, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 23.26, sonntag: 5.82, wochenfeiertag: 8.14, vorfest24Und31Dez: 5.82, nachtNiedrig: 5.82, nachtHoch: 6.40, bereitschaftZuschlag: 3.49, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 22.63, sonntag: 5.66, wochenfeiertag: 7.92, vorfest24Und31Dez: 5.66, nachtNiedrig: 5.66, nachtHoch: 6.22, bereitschaftZuschlag: 3.39, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 21.99, sonntag: 5.50, wochenfeiertag: 7.70, vorfest24Und31Dez: 5.50, nachtNiedrig: 5.50, nachtHoch: 6.05, bereitschaftZuschlag: 3.30, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 20.44, sonntag: 5.11, wochenfeiertag: 7.15, vorfest24Und31Dez: 5.11, nachtNiedrig: 5.11, nachtHoch: 5.62, bereitschaftZuschlag: 3.07, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 19.61, sonntag: 4.90, wochenfeiertag: 6.86, vorfest24Und31Dez: 4.90, nachtNiedrig: 4.90, nachtHoch: 5.39, bereitschaftZuschlag: 2.94, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 18.11, sonntag: 4.53, wochenfeiertag: 6.34, vorfest24Und31Dez: 4.53, nachtNiedrig: 4.53, nachtHoch: 4.98, bereitschaftZuschlag: 2.72, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 15.45, sonntag: 3.86, wochenfeiertag: 5.41, vorfest24Und31Dez: 3.86, nachtNiedrig: 3.86, nachtHoch: 4.25, bereitschaftZuschlag: 2.32, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 51), gültig ab 01.03.2026.",
    },
    {
      gueltigAb: "2026-07-01",
      gueltigBis: "2026-12-31",
      wert: {
        sonntagProzent: 25,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: 25,
        nachtNiedrigProzent: 25,
        nachtHochProzent: 27.5,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 65.15, sonntag: 16.29, wochenfeiertag: 22.80, vorfest24Und31Dez: 16.29, nachtNiedrig: 16.29, nachtHoch: 17.92, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: 60.23 },
          { eg: "A III", stundenentgelt: 59.03, sonntag: 14.76, wochenfeiertag: 20.66, vorfest24Und31Dez: 14.76, nachtNiedrig: 14.76, nachtHoch: 16.23, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: 54.58 },
          { eg: "A II", stundenentgelt: 47.66, sonntag: 11.92, wochenfeiertag: 16.68, vorfest24Und31Dez: 11.92, nachtNiedrig: 11.92, nachtHoch: 13.11, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: 44.06 },
          { eg: "A I", stundenentgelt: 34.12, sonntag: 8.53, wochenfeiertag: 11.94, vorfest24Und31Dez: 8.53, nachtNiedrig: 8.53, nachtHoch: 9.38, bereitschaftZuschlag: 5.12, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 45.83, sonntag: 11.46, wochenfeiertag: 16.04, vorfest24Und31Dez: 11.46, nachtNiedrig: 11.46, nachtHoch: 12.60, bereitschaftZuschlag: 6.87, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 41.03, sonntag: 10.26, wochenfeiertag: 14.36, vorfest24Und31Dez: 10.26, nachtNiedrig: 10.26, nachtHoch: 11.28, bereitschaftZuschlag: 6.15, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 36.22, sonntag: 9.06, wochenfeiertag: 12.68, vorfest24Und31Dez: 9.06, nachtNiedrig: 9.06, nachtHoch: 9.96, bereitschaftZuschlag: 5.43, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 32.38, sonntag: 8.10, wochenfeiertag: 11.33, vorfest24Und31Dez: 8.10, nachtNiedrig: 8.10, nachtHoch: 8.90, bereitschaftZuschlag: 4.86, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 29.98, sonntag: 7.50, wochenfeiertag: 10.49, vorfest24Und31Dez: 7.50, nachtNiedrig: 7.50, nachtHoch: 8.24, bereitschaftZuschlag: 4.50, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 26.62, sonntag: 6.66, wochenfeiertag: 9.32, vorfest24Und31Dez: 6.66, nachtNiedrig: 6.66, nachtHoch: 7.32, bereitschaftZuschlag: 3.99, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 24.10, sonntag: 6.03, wochenfeiertag: 8.44, vorfest24Und31Dez: 6.03, nachtNiedrig: 6.03, nachtHoch: 6.63, bereitschaftZuschlag: 3.62, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 23.26, sonntag: 5.82, wochenfeiertag: 8.14, vorfest24Und31Dez: 5.82, nachtNiedrig: 5.82, nachtHoch: 6.40, bereitschaftZuschlag: 3.49, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 22.63, sonntag: 5.66, wochenfeiertag: 7.92, vorfest24Und31Dez: 5.66, nachtNiedrig: 5.66, nachtHoch: 6.22, bereitschaftZuschlag: 3.39, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 21.99, sonntag: 5.50, wochenfeiertag: 7.70, vorfest24Und31Dez: 5.50, nachtNiedrig: 5.50, nachtHoch: 6.05, bereitschaftZuschlag: 3.30, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 20.44, sonntag: 5.11, wochenfeiertag: 7.15, vorfest24Und31Dez: 5.11, nachtNiedrig: 5.11, nachtHoch: 5.62, bereitschaftZuschlag: 3.07, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 19.61, sonntag: 4.90, wochenfeiertag: 6.86, vorfest24Und31Dez: 4.90, nachtNiedrig: 4.90, nachtHoch: 5.39, bereitschaftZuschlag: 2.94, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 18.11, sonntag: 4.53, wochenfeiertag: 6.34, vorfest24Und31Dez: 4.53, nachtNiedrig: 4.53, nachtHoch: 4.98, bereitschaftZuschlag: 2.72, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 15.45, sonntag: 3.86, wochenfeiertag: 5.41, vorfest24Und31Dez: 3.86, nachtNiedrig: 3.86, nachtHoch: 4.25, bereitschaftZuschlag: 2.32, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 51), gültig ab 01.07.2026.",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-06-30",
      wert: {
        sonntagProzent: 30,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: 25,
        nachtNiedrigProzent: null,
        nachtHochProzent: 27.5,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 65.80, sonntag: 19.74, wochenfeiertag: 23.03, vorfest24Und31Dez: 16.45, nachtNiedrig: null, nachtHoch: 18.10, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: 60.23 },
          { eg: "A III", stundenentgelt: 59.62, sonntag: 17.89, wochenfeiertag: 20.87, vorfest24Und31Dez: 14.91, nachtNiedrig: null, nachtHoch: 16.40, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: 54.58 },
          { eg: "A II", stundenentgelt: 48.13, sonntag: 14.44, wochenfeiertag: 16.85, vorfest24Und31Dez: 12.03, nachtNiedrig: null, nachtHoch: 13.24, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: 44.06 },
          { eg: "A I", stundenentgelt: 34.46, sonntag: 10.34, wochenfeiertag: 12.06, vorfest24Und31Dez: 8.62, nachtNiedrig: null, nachtHoch: 9.48, bereitschaftZuschlag: 5.17, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 46.29, sonntag: 13.89, wochenfeiertag: 16.20, vorfest24Und31Dez: 11.57, nachtNiedrig: null, nachtHoch: 12.73, bereitschaftZuschlag: 6.94, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 41.44, sonntag: 12.43, wochenfeiertag: 14.50, vorfest24Und31Dez: 10.36, nachtNiedrig: null, nachtHoch: 11.40, bereitschaftZuschlag: 6.22, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 36.59, sonntag: 10.98, wochenfeiertag: 12.81, vorfest24Und31Dez: 9.15, nachtNiedrig: null, nachtHoch: 10.06, bereitschaftZuschlag: 5.49, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 32.71, sonntag: 9.81, wochenfeiertag: 11.45, vorfest24Und31Dez: 8.18, nachtNiedrig: null, nachtHoch: 9.00, bereitschaftZuschlag: 4.91, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 30.28, sonntag: 9.08, wochenfeiertag: 10.60, vorfest24Und31Dez: 7.57, nachtNiedrig: null, nachtHoch: 8.33, bereitschaftZuschlag: 4.54, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 26.88, sonntag: 8.06, wochenfeiertag: 9.41, vorfest24Und31Dez: 6.72, nachtNiedrig: null, nachtHoch: 7.39, bereitschaftZuschlag: 4.03, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 24.34, sonntag: 7.30, wochenfeiertag: 8.52, vorfest24Und31Dez: 6.09, nachtNiedrig: null, nachtHoch: 6.69, bereitschaftZuschlag: 3.65, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 23.49, sonntag: 7.05, wochenfeiertag: 8.22, vorfest24Und31Dez: 5.87, nachtNiedrig: null, nachtHoch: 6.46, bereitschaftZuschlag: 3.52, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 22.86, sonntag: 6.86, wochenfeiertag: 8.00, vorfest24Und31Dez: 5.72, nachtNiedrig: null, nachtHoch: 6.29, bereitschaftZuschlag: 3.43, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 22.21, sonntag: 6.66, wochenfeiertag: 7.77, vorfest24Und31Dez: 5.55, nachtNiedrig: null, nachtHoch: 6.11, bereitschaftZuschlag: 3.33, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 20.65, sonntag: 6.20, wochenfeiertag: 7.23, vorfest24Und31Dez: 5.16, nachtNiedrig: null, nachtHoch: 5.68, bereitschaftZuschlag: 3.10, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 19.80, sonntag: 5.94, wochenfeiertag: 6.93, vorfest24Und31Dez: 4.95, nachtNiedrig: null, nachtHoch: 5.45, bereitschaftZuschlag: 2.97, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 18.30, sonntag: 5.49, wochenfeiertag: 6.41, vorfest24Und31Dez: 4.58, nachtNiedrig: null, nachtHoch: 5.03, bereitschaftZuschlag: 2.75, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 15.61, sonntag: 4.68, wochenfeiertag: 5.46, vorfest24Und31Dez: 3.90, nachtNiedrig: null, nachtHoch: 4.29, bereitschaftZuschlag: 2.34, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 52), gültig ab 01.01.2027 (Sonntag 30 %, 24./31.12. 25 %, Nacht einheitlich 27,5 %).",
    },
    {
      gueltigAb: "2027-07-01",
      gueltigBis: "2027-12-31",
      wert: {
        sonntagProzent: 30,
        wochenfeiertagProzent: 35,
        vorfest24Und31DezProzent: 25,
        nachtNiedrigProzent: null,
        nachtHochProzent: 30,
        bereitschaftZuschlagProzent: 15,
        zeilen: [
          { eg: "A IV", stundenentgelt: 67.71, sonntag: 20.31, wochenfeiertag: 23.70, vorfest24Und31Dez: 16.93, nachtNiedrig: null, nachtHoch: 20.31, bereitschaftZuschlag: 9.03, bereitschaftA2BisA4: 60.23 },
          { eg: "A III", stundenentgelt: 61.35, sonntag: 18.41, wochenfeiertag: 21.47, vorfest24Und31Dez: 15.34, nachtNiedrig: null, nachtHoch: 18.41, bereitschaftZuschlag: 8.19, bereitschaftA2BisA4: 54.58 },
          { eg: "A II", stundenentgelt: 49.53, sonntag: 14.86, wochenfeiertag: 17.34, vorfest24Und31Dez: 12.38, nachtNiedrig: null, nachtHoch: 14.86, bereitschaftZuschlag: 6.61, bereitschaftA2BisA4: 44.06 },
          { eg: "A I", stundenentgelt: 35.46, sonntag: 10.64, wochenfeiertag: 12.41, vorfest24Und31Dez: 8.87, nachtNiedrig: null, nachtHoch: 10.64, bereitschaftZuschlag: 5.32, bereitschaftA2BisA4: null },
          { eg: "E 14", stundenentgelt: 47.54, sonntag: 14.26, wochenfeiertag: 16.64, vorfest24Und31Dez: 11.89, nachtNiedrig: null, nachtHoch: 14.26, bereitschaftZuschlag: 7.13, bereitschaftA2BisA4: null },
          { eg: "E 13", stundenentgelt: 42.56, sonntag: 12.77, wochenfeiertag: 14.90, vorfest24Und31Dez: 10.64, nachtNiedrig: null, nachtHoch: 12.77, bereitschaftZuschlag: 6.38, bereitschaftA2BisA4: null },
          { eg: "E 12", stundenentgelt: 37.58, sonntag: 11.27, wochenfeiertag: 13.15, vorfest24Und31Dez: 9.40, nachtNiedrig: null, nachtHoch: 11.27, bereitschaftZuschlag: 5.64, bereitschaftA2BisA4: null },
          { eg: "E 11", stundenentgelt: 33.59, sonntag: 10.08, wochenfeiertag: 11.76, vorfest24Und31Dez: 8.40, nachtNiedrig: null, nachtHoch: 10.08, bereitschaftZuschlag: 5.04, bereitschaftA2BisA4: null },
          { eg: "E 10", stundenentgelt: 31.10, sonntag: 9.33, wochenfeiertag: 10.89, vorfest24Und31Dez: 7.78, nachtNiedrig: null, nachtHoch: 9.33, bereitschaftZuschlag: 4.67, bereitschaftA2BisA4: null },
          { eg: "E 9", stundenentgelt: 27.61, sonntag: 8.28, wochenfeiertag: 9.66, vorfest24Und31Dez: 6.90, nachtNiedrig: null, nachtHoch: 8.28, bereitschaftZuschlag: 4.14, bereitschaftA2BisA4: null },
          { eg: "E 8a", stundenentgelt: 24.99, sonntag: 7.50, wochenfeiertag: 8.75, vorfest24Und31Dez: 6.25, nachtNiedrig: null, nachtHoch: 7.50, bereitschaftZuschlag: 3.75, bereitschaftA2BisA4: null },
          { eg: "E 8", stundenentgelt: 24.12, sonntag: 7.24, wochenfeiertag: 8.44, vorfest24Und31Dez: 6.03, nachtNiedrig: null, nachtHoch: 7.24, bereitschaftZuschlag: 3.62, bereitschaftA2BisA4: null },
          { eg: "E 7", stundenentgelt: 23.48, sonntag: 7.04, wochenfeiertag: 8.22, vorfest24Und31Dez: 5.87, nachtNiedrig: null, nachtHoch: 7.04, bereitschaftZuschlag: 3.52, bereitschaftA2BisA4: null },
          { eg: "E 6", stundenentgelt: 22.81, sonntag: 6.84, wochenfeiertag: 7.98, vorfest24Und31Dez: 5.70, nachtNiedrig: null, nachtHoch: 6.84, bereitschaftZuschlag: 3.42, bereitschaftA2BisA4: null },
          { eg: "E 5", stundenentgelt: 21.20, sonntag: 6.36, wochenfeiertag: 7.42, vorfest24Und31Dez: 5.30, nachtNiedrig: null, nachtHoch: 6.36, bereitschaftZuschlag: 3.18, bereitschaftA2BisA4: null },
          { eg: "E 4", stundenentgelt: 20.34, sonntag: 6.10, wochenfeiertag: 7.12, vorfest24Und31Dez: 5.09, nachtNiedrig: null, nachtHoch: 6.10, bereitschaftZuschlag: 3.05, bereitschaftA2BisA4: null },
          { eg: "E 3", stundenentgelt: 18.79, sonntag: 5.64, wochenfeiertag: 6.58, vorfest24Und31Dez: 4.70, nachtNiedrig: null, nachtHoch: 5.64, bereitschaftZuschlag: 2.82, bereitschaftA2BisA4: null },
          { eg: "E 2", stundenentgelt: 16.03, sonntag: 4.81, wochenfeiertag: 5.61, vorfest24Und31Dez: 4.01, nachtNiedrig: null, nachtHoch: 4.81, bereitschaftZuschlag: 2.40, bereitschaftA2BisA4: null },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1a (PDF S. 52), gültig ab 01.07.2027 (Nacht einheitlich 30 %).",
    },
  ], stichtag, "eur_je_stunde_tabelle", "Teil B IV Nr. 1a außerhalb Laufzeit 01.02.2025–31.12.2027 (fail-closed null).");

  const stundenUeberstunden1b = stichtagAuswahl([
    {
      gueltigAb: "2025-02-01",
      gueltigBis: "2025-12-31",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[56.19, 8.43], [60.23, 9.03], null, null] },
          { eg: "A III", stufen: [[47.71, 7.16], [50.54, 7.58], [54.58, 8.19], null] },
          { eg: "A II", stufen: [[38.02, 5.70], [41.24, 6.19], [44.06, 6.61], [45.71, 6.86]] },
          { eg: "A I", stufen: [[29.06, 4.36], [30.36, 4.55], [31.54, 5.04], [33.58, 5.04]] },
          { eg: "E 14", stufen: [[39.89, 5.98], [42.24, 6.34], [44.58, 6.69], [46.93, 7.04]] },
          { eg: "E 13", stufen: [[35.71, 5.36], [37.81, 5.67], [39.91, 5.99], [42.01, 6.30]] },
          { eg: "E 12", stufen: [[31.53, 4.73], [33.38, 5.01], [35.24, 5.29], [37.09, 5.56]] },
          { eg: "E 11", stufen: [[28.18, 4.23], [29.84, 4.48], [31.50, 4.73], [33.16, 4.97]] },
          { eg: "E 10", stufen: [[26.09, 3.91], [27.63, 4.14], [29.16, 4.37], [30.70, 4.61]] },
          { eg: "E 9", stufen: [[23.17, 3.48], [24.53, 3.68], [25.89, 3.88], [27.26, 4.09]] },
          { eg: "E 8a", stufen: [null, [22.21, 5.55], [23.44, 5.86], [25.53, 6.38]] },
          { eg: "E 8", stufen: [[20.26, 5.07], [21.44, 5.36], [22.62, 5.66], [23.81, 5.95]] },
          { eg: "E 7", stufen: [[19.70, 4.93], [20.86, 5.22], [22.02, 5.51], [23.18, 5.80]] },
          { eg: "E 6", stufen: [[19.14, 4.79], [19.59, 4.90], [21.39, 5.35], [22.52, 5.63]] },
          { eg: "E 5", stufen: [[19.06, 4.77], [19.40, 4.85], [19.89, 4.97], null] },
          { eg: "E 4", stufen: [[18.05, 5.42], [18.68, 5.60], [19.07, 5.72], null] },
          { eg: "E 3", stufen: [[16.65, 5.00], [17.23, 5.17], [17.62, 5.29], null] },
          { eg: "E 2", stufen: [[15.03, 4.51], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 53), gültig ab 01.02.2025; Paare [Stundenentgelt, Überstundenzuschlag] für Stufen 1–4. E 8a beginnt erst bei Stufe 2. Original-Druckwert A I Stufe 3 Zuschlag = 5,04 € (rechnerisch 15 % × 31,54 € = 4,73 €).",
    },
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-02-28",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[59.58, 8.94], [63.87, 9.58], null, null] },
          { eg: "A III", stufen: [[50.59, 7.59], [53.59, 8.04], [57.88, 8.68], null] },
          { eg: "A II", stufen: [[40.31, 6.05], [43.73, 6.56], [46.72, 7.01], [48.47, 7.27]] },
          { eg: "A I", stufen: [[30.82, 4.62], [32.20, 4.83], [33.45, 5.02], [35.61, 5.34]] },
          { eg: "E 14", stufen: [[39.89, 5.98], [42.24, 6.34], [44.58, 6.69], [46.93, 7.04]] },
          { eg: "E 13", stufen: [[35.71, 5.36], [37.81, 5.67], [39.91, 5.99], [42.01, 6.30]] },
          { eg: "E 12", stufen: [[31.53, 4.73], [33.38, 5.01], [35.24, 5.29], [37.09, 5.56]] },
          { eg: "E 11", stufen: [[28.18, 4.23], [29.84, 4.48], [31.50, 4.73], [33.16, 4.97]] },
          { eg: "E 10", stufen: [[26.09, 3.91], [27.63, 4.14], [29.16, 4.37], [30.70, 4.61]] },
          { eg: "E 9", stufen: [[23.17, 3.48], [24.53, 3.68], [25.89, 3.88], [27.26, 4.09]] },
          { eg: "E 8a", stufen: [null, [22.21, 5.55], [23.44, 5.86], [25.53, 6.38]] },
          { eg: "E 8", stufen: [[20.26, 5.07], [21.44, 5.36], [22.62, 5.66], [23.81, 5.95]] },
          { eg: "E 7", stufen: [[19.70, 4.93], [20.86, 5.22], [22.02, 5.51], [23.18, 5.80]] },
          { eg: "E 6", stufen: [[19.14, 4.79], [19.59, 4.90], [21.39, 5.35], [22.52, 5.63]] },
          { eg: "E 5", stufen: [[19.06, 4.77], [19.40, 4.85], [19.89, 4.97], null] },
          { eg: "E 4", stufen: [[18.05, 5.42], [18.68, 5.60], [19.07, 5.72], null] },
          { eg: "E 3", stufen: [[16.65, 5.00], [17.23, 5.17], [17.62, 5.29], null] },
          { eg: "E 2", stufen: [[15.03, 4.51], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 53), gültig ab 01.01.2026; E 8a beginnt bei Stufe 2.",
    },
    {
      gueltigAb: "2026-03-01",
      gueltigBis: "2026-06-30",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[59.58, 8.94], [63.87, 9.58], null, null] },
          { eg: "A III", stufen: [[50.59, 7.59], [53.59, 8.04], [57.88, 8.68], null] },
          { eg: "A II", stufen: [[40.31, 6.05], [43.73, 6.56], [46.72, 7.01], [48.47, 7.27]] },
          { eg: "A I", stufen: [[30.82, 4.62], [32.20, 4.83], [33.45, 5.02], [35.61, 5.34]] },
          { eg: "E 14", stufen: [[41.01, 6.15], [43.42, 6.51], [45.83, 6.87], [48.24, 7.24]] },
          { eg: "E 13", stufen: [[36.71, 5.51], [38.87, 5.83], [41.03, 6.15], [43.19, 6.48]] },
          { eg: "E 12", stufen: [[32.41, 4.86], [34.32, 5.15], [36.22, 5.43], [38.13, 5.72]] },
          { eg: "E 11", stufen: [[28.97, 4.35], [30.68, 4.60], [32.38, 4.86], [34.09, 5.11]] },
          { eg: "E 10", stufen: [[26.82, 4.02], [28.40, 4.26], [29.98, 4.50], [31.56, 4.73]] },
          { eg: "E 9", stufen: [[23.82, 3.57], [25.22, 3.78], [26.62, 3.99], [28.02, 4.20]] },
          { eg: "E 8a", stufen: [null, [22.83, 5.71], [24.10, 6.03], [26.25, 6.56]] },
          { eg: "E 8", stufen: [[20.83, 5.21], [22.04, 5.51], [23.26, 5.82], [24.48, 6.12]] },
          { eg: "E 7", stufen: [[20.25, 5.06], [21.44, 5.36], [22.63, 5.66], [23.83, 5.96]] },
          { eg: "E 6", stufen: [[19.67, 4.92], [20.14, 5.04], [21.99, 5.50], [23.15, 5.79]] },
          { eg: "E 5", stufen: [[19.59, 4.90], [19.94, 4.99], [20.44, 5.11], null] },
          { eg: "E 4", stufen: [[18.56, 5.57], [19.20, 5.76], [19.61, 5.88], null] },
          { eg: "E 3", stufen: [[17.12, 5.14], [17.71, 5.31], [18.11, 5.43], null] },
          { eg: "E 2", stufen: [[15.45, 4.64], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 54), gültig ab 01.03.2026; E 8a beginnt bei Stufe 2.",
    },
    {
      gueltigAb: "2026-07-01",
      gueltigBis: "2026-12-31",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[60.77, 9.12], [65.15, 9.77], null, null] },
          { eg: "A III", stufen: [[51.60, 7.74], [54.66, 8.20], [59.03, 8.85], null] },
          { eg: "A II", stufen: [[41.12, 6.17], [44.60, 6.69], [47.66, 7.15], [49.44, 7.42]] },
          { eg: "A I", stufen: [[31.44, 4.72], [32.84, 4.93], [34.12, 5.12], [36.32, 5.45]] },
          { eg: "E 14", stufen: [[41.01, 6.15], [43.42, 6.51], [45.83, 6.87], [48.24, 7.24]] },
          { eg: "E 13", stufen: [[36.71, 5.51], [38.87, 5.83], [41.03, 6.15], [43.19, 6.48]] },
          { eg: "E 12", stufen: [[32.41, 4.86], [34.32, 5.15], [36.22, 5.43], [38.13, 5.72]] },
          { eg: "E 11", stufen: [[28.97, 4.35], [30.68, 4.60], [32.38, 4.86], [34.09, 5.11]] },
          { eg: "E 10", stufen: [[26.82, 4.02], [28.40, 4.26], [29.98, 4.50], [31.56, 4.73]] },
          { eg: "E 9", stufen: [[23.82, 3.57], [25.22, 3.78], [26.62, 3.99], [28.02, 4.20]] },
          { eg: "E 8a", stufen: [null, [22.83, 5.71], [24.10, 6.03], [26.25, 6.56]] },
          { eg: "E 8", stufen: [[20.83, 5.21], [22.04, 5.51], [23.26, 5.82], [24.48, 6.12]] },
          { eg: "E 7", stufen: [[20.25, 5.06], [21.44, 5.36], [22.63, 5.66], [23.83, 5.96]] },
          { eg: "E 6", stufen: [[19.67, 4.92], [20.14, 5.04], [21.99, 5.50], [23.15, 5.79]] },
          { eg: "E 5", stufen: [[19.59, 4.90], [19.94, 4.99], [20.44, 5.11], null] },
          { eg: "E 4", stufen: [[18.56, 5.57], [19.20, 5.76], [19.61, 5.88], null] },
          { eg: "E 3", stufen: [[17.12, 5.14], [17.71, 5.31], [18.11, 5.43], null] },
          { eg: "E 2", stufen: [[15.45, 4.64], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 54), gültig ab 01.07.2026; E 8a beginnt bei Stufe 2.",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-06-30",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[61.38, 9.21], [65.80, 9.87], null, null] },
          { eg: "A III", stufen: [[52.12, 7.82], [55.21, 8.28], [59.62, 8.94], null] },
          { eg: "A II", stufen: [[41.53, 6.23], [45.05, 6.76], [48.13, 7.22], [49.93, 7.49]] },
          { eg: "A I", stufen: [[31.75, 4.76], [33.17, 4.98], [34.46, 5.17], [36.69, 5.50]] },
          { eg: "E 14", stufen: [[41.42, 6.21], [43.85, 6.58], [46.29, 6.94], [48.73, 7.31]] },
          { eg: "E 13", stufen: [[37.08, 5.56], [39.26, 5.89], [41.44, 6.22], [43.62, 6.54]] },
          { eg: "E 12", stufen: [[32.74, 4.91], [34.66, 5.20], [36.59, 5.49], [38.51, 5.78]] },
          { eg: "E 11", stufen: [[29.26, 4.39], [30.98, 4.65], [32.71, 4.91], [34.43, 5.16]] },
          { eg: "E 10", stufen: [[27.09, 4.06], [28.69, 4.30], [30.28, 4.54], [31.87, 4.78]] },
          { eg: "E 9", stufen: [[24.05, 3.61], [25.47, 3.82], [26.88, 4.03], [28.30, 4.25]] },
          { eg: "E 8a", stufen: [null, [23.06, 5.77], [24.34, 6.09], [26.51, 6.63]] },
          { eg: "E 8", stufen: [[21.04, 5.26], [22.26, 5.57], [23.49, 5.87], [24.72, 6.18]] },
          { eg: "E 7", stufen: [[20.45, 5.11], [21.66, 5.42], [22.86, 5.72], [24.06, 6.02]] },
          { eg: "E 6", stufen: [[19.87, 4.97], [20.34, 5.09], [22.21, 5.55], [23.38, 5.85]] },
          { eg: "E 5", stufen: [[19.78, 4.95], [20.14, 5.04], [20.65, 5.16], null] },
          { eg: "E 4", stufen: [[18.75, 5.63], [19.39, 5.82], [19.80, 5.94], null] },
          { eg: "E 3", stufen: [[17.29, 5.19], [17.89, 5.37], [18.30, 5.49], null] },
          { eg: "E 2", stufen: [[15.61, 4.68], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 55), gültig ab 01.01.2027; E 8a beginnt bei Stufe 2.",
    },
    {
      gueltigAb: "2027-07-01",
      gueltigBis: "2027-12-31",
      wert: {
        zeilen: [
          { eg: "A IV", stufen: [[63.16, 9.47], [67.71, 10.16], null, null] },
          { eg: "A III", stufen: [[53.63, 8.04], [56.81, 8.52], [61.35, 9.20], null] },
          { eg: "A II", stufen: [[42.74, 6.41], [46.35, 6.95], [49.53, 7.43], [51.38, 7.71]] },
          { eg: "A I", stufen: [[32.67, 4.90], [34.13, 5.12], [35.46, 5.32], [37.75, 5.66]] },
          { eg: "E 14", stufen: [[42.54, 6.38], [45.04, 6.76], [47.54, 7.13], [50.04, 7.51]] },
          { eg: "E 13", stufen: [[38.08, 5.71], [40.32, 6.05], [42.56, 6.38], [44.80, 6.72]] },
          { eg: "E 12", stufen: [[33.62, 5.04], [35.60, 5.34], [37.58, 5.64], [39.55, 5.93]] },
          { eg: "E 11", stufen: [[30.05, 4.51], [31.82, 4.77], [33.59, 5.04], [35.36, 5.30]] },
          { eg: "E 10", stufen: [[27.82, 4.17], [29.46, 4.42], [31.10, 4.67], [32.73, 4.91]] },
          { eg: "E 9", stufen: [[24.70, 3.71], [26.16, 3.92], [27.61, 4.14], [29.06, 4.36]] },
          { eg: "E 8a", stufen: [null, [23.68, 5.92], [24.99, 6.25], [27.23, 6.81]] },
          { eg: "E 8", stufen: [[21.61, 5.40], [22.86, 5.72], [24.12, 6.03], [25.39, 6.35]] },
          { eg: "E 7", stufen: [[21.01, 5.25], [22.24, 5.56], [23.48, 5.87], [24.71, 6.18]] },
          { eg: "E 6", stufen: [[20.41, 5.10], [20.89, 5.22], [22.81, 5.70], [24.01, 6.00]] },
          { eg: "E 5", stufen: [[20.32, 5.08], [20.69, 5.17], [21.20, 5.30], null] },
          { eg: "E 4", stufen: [[19.25, 5.78], [19.92, 5.98], [20.34, 6.10], null] },
          { eg: "E 3", stufen: [[17.75, 5.33], [18.37, 5.51], [18.79, 5.64], null] },
          { eg: "E 2", stufen: [[16.03, 4.81], null, null, null] },
        ],
      },
      quelle: Q_TVDN_12,
      hinweis: "Teil B IV Nr. 1b (PDF S. 55), gültig ab 01.07.2027; E 8a beginnt bei Stufe 2.",
    },
  ], stichtag, "eur_je_stunde_tabelle", "Teil B IV Nr. 1b außerhalb Laufzeit 01.02.2025–31.12.2027 (fail-closed null).");

  return {
    region: "tv-dn-niedersachsen",
    name: "TV DN — Tarifvertrag Diakonie Niedersachsen (DDN)",
    regelwerkTyp: "tv_dn_eigenstaendig",
    anwendungsbereich: "Eigenständiger Tarifvertrag (kein AVR.DD!) für DDN-Mitgliedsunternehmen in Niedersachsen (Stand 12. ÄTV vom 02.12.2025, durchgeschrieben 2026-04-10).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_TVDN_12.fassungStand,
      epistemischerStatus: "primaerquelle_verifiziert",
    },
    entgeltrunde,
    aerzteEntgeltrunde,
    einmalzahlung2026,
    stundenentgelttabellen: {
      tabelle1aZeitzuschlaege: stundenZeitzuschlaege1a,
      tabelle1bUeberstunden: stundenUeberstunden1b,
    },
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(38.5, "stunden_je_woche", Q_TVDN_12, { hinweis: "§ 9 Abs. 1 TV DN (per DV 40 h mit Ausgleichstagen nach § 11 Abs. 2)." }),
      ausgleichszeitraum: wertEintrag("8_wochen", "zeitraum", Q_TVDN_12, { hinweis: "§ 11 Abs. 1 TV DN (ohne Gleitzeit/Budget/Konto)." }),
      hoechstarbeitszeitZweiWochen: wertEintrag(96, "stunden_je_14_tage", Q_TVDN_12, { hinweis: "§ 8 Abs. 14 TV DN." }),
      freieTagePro14Tage: wertEintrag(4, "tage_je_14_tage", Q_TVDN_12, { hinweis: "§ 12 Abs. 1 TV DN (je 2 zusammenhängend, mind. 1 Sonntag)." }),
      ueberstundenAusgleichWochen: wertEintrag(12, "wochen", Q_TVDN_12, { hinweis: "§ 16 Abs. 2 TV DN." }),
    },
    ruhezeitUndPausen: {
      pausenRegel: wertEintrag({ ab6Bis9hMin: 30, ab9hMin: 45, mindestAbschnittMin: 15 }, "objekt", Q_TVDN_12, { hinweis: "§ 14 Abs. 1–2 TV DN (Kurzpausen ≥ 10 min bezahlt per DV)." }),
      ruhezeitStunden: wertEintrag(11, "stunden", Q_TVDN_12, { hinweis: "§ 15 Abs. 1 TV DN." }),
      ruhezeitKuerzungDvOhneRbMinStunden: wertEintrag(10, "stunden", Q_TVDN_12, { hinweis: "§ 15 Abs. 2 TV DN (Ausgleich 8 Wochen)." }),
      ruhezeitKuerzungPflegeMinStunden: wertEintrag(9, "stunden", Q_TVDN_12, { hinweis: "§ 15 Abs. 3 TV DN (max. 2×/2 Wochen, Ausgleich 8 Wochen)." }),
    },
    nachtfenster: {
      von: wertEintrag("22:00", "uhrzeit", Q_TVDN_12, { hinweis: "§ 8 Abs. 3 TV DN." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_TVDN_12),
    },
    zuschlaege: {
      ueberstunden: wertEintrag({ "E2-E4": 30, "E5-E8a": 25, "E9-E14_AI-AIV": 15 }, "prozent_staffel", Q_TVDN_12, { hinweis: "§ 17 Abs. 5 Buchst. a (12. ÄTV S. 13); EG E 1 ist im TV DN entfallen (Teil B II Nr. 1 S. 36)." }),
      sonntag,
      feiertag: wertEintrag(35, "prozent", Q_TVDN_12, { hinweis: "§ 17 Abs. 5 Buchst. c (inkl. Ostersonntag, Pfingstsonntag)." }),
      nacht,
      vorfesttage24Und31Dez: wertEintrag(25, "prozent", Q_TVDN_12, { hinweis: "§ 17 Abs. 5 Buchst. e (ab 06:00 Uhr; 12. ÄTV S. 14)." }),
      samstag: wertEintrag(null, "prozent", Q_TVDN_12, { hinweis: "Kein Samstagszuschlag in § 17 Abs. 5 TV DN (Stand 12. ÄTV)." }),
    },
    schichtzulagen: {
      schichtMonat,
      vertretungszuschlaege,
    },
    bereitschaftUndRufbereitschaft: {
      anlage: "Teil C Anlage IV (Abschnitte A & B)",
      stufenAbschnittA: wertEintrag(
        [
          { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 25, faktor: 0.70 },
          { stufe: "II", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.85 },
          { stufe: "III", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 1.00 },
        ],
        "faktor_staffel",
        Q_TVDN_12,
        { hinweis: "Anlage IV A Abs. 8–9a, 12 (Ärzte/Pflege/MTA/Rettung): max. 8 BD/Monat, +15 % Auszahlungszuschlag nichtärztlich, +25 % Feiertag Funktionsdienst." },
      ),
      stufenAbschnittB: wertEintrag(
        [
          { stufe: "I", einsatzanteilVon: 0, einsatzanteilBis: 25, faktor: 0.40 },
          { stufe: "II", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.55 },
          { stufe: "III", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.70 },
        ],
        "faktor_staffel",
        Q_TVDN_12,
        { hinweis: "Anlage IV B Abs. 3–5, 9 (andere Mitarbeitende): max. 16 h / per DV 24 h, Opt-out 58 h/Woche." },
      ),
      rufbereitschaftFaktor: wertEintrag(0.125, "faktor", Q_TVDN_12, { hinweis: "Anlage IV A Abs. 11 & B Abs. 11: 12,5 %, 3 h Garantie außerhalb, 10 Min Telefon, max. 12×/Monat, Ruhezeitkürzung ≤ ½ binnen 8 Wo." }),
    },
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(31, "arbeitstage_je_jahr", Q_TVDN_12, { hinweis: "§ 32 Abs. 9 TV DN ab Urlaubsjahr 2025 (vorher 30 AT; 12. ÄTV S. 23)." }),
      zusatzurlaubNachtStaffel: wertEintrag(
        { standardJeStunden: 150, inSchichtJeStunden: 110, deckelTage: 4 },
        "objekt",
        Q_TVDN_12,
        { hinweis: "§ 32 Abs. 10–11 TV DN (12. ÄTV S. 24)." },
      ),
    },
    mvgEkd: AVR_MVG_EKD_REFERENZ,
  };
}

function baueAvrBayern(stichtag) {
  const entgeltrunde = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-12-31",
      wert: { linearProzent: 3.0, mindestbetragEur: 110, eg2Bis3ErhoehungEur: 150, azubiEur: 75 },
      quelle: Q_ARKBY_20250723,
      hinweis: "ARK-Bayern-Beschluss vom 22.07.2025 (Pressemitteilung 23.07.2025): +3 % mind. 110 € ab 01.01.2026, Laufzeit bis 31.12.2026; EG 2–3 +150 €; EG 4–5 Zulage +50 € (Anlage 3b § 3); Azubis +75 €/Mo.",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-12-31",
      wert: { linearProzent: 2.5, mindestbetragEur: null, azubiPraktikantDualEur: 75, stufe6Ab: "2027-07-01" },
      quelle: Q_ARKBY_20260717,
      hinweis: "ARK-Bayern-Beschluss vom 17.07.2026: +2,5 % linear 01.01.–31.12.2027; Azubis/Anerkennungspraktikanten/Duale Stud. +75 €/Mo.; ab 01.07.2027 Stufe 6 (Stufe 4→5: 84→72 Mo., Stufe 5→6: 60 Mo.).",
    },
  ], stichtag, "entgeltrunde", "Außerhalb der verifizierten AVR-Bayern-Entgeltrunden 2026–2027 (fail-closed null).");

  const anlage3Tabelle = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-12-31",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Sonderstufe"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 84, sonderstufeGesamtMonate: 180 },
        zeilen: AVR_BAYERN_ANLAGE3_20260101,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 3 gültig ab 01.01.2026 (PDF S. 70, Beschluss 22.07.2025; E 01 entfällt; WP-Download-Manager-Slug lautet noch avr-bayern-stand-21-05-2026).",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-06-30",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Sonderstufe"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 84, sonderstufeGesamtMonate: 180 },
        zeilen: AVR_BAYERN_ANLAGE3_20270101,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 3 gültig ab 01.01.2027 (+2,5 % linear; PDF S. 71, Beschluss 17.07.2026; E 01 entfällt).",
    },
    {
      gueltigAb: "2027-07-01",
      gueltigBis: "2027-12-31",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Stufe 6"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 72, stufe5Zu6Monate: 60 },
        zeilen: AVR_BAYERN_ANLAGE3_20270101,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 3 gültig ab 01.07.2027 (identische Euro-Beträge wie 01.01.2027; Sonderstufe wird reguläre Stufe 6, Laufzeiten 72/60 Mo. gem. § 36 Abs. 3; PDF S. 32 & 72, Beschluss 17.07.2026).",
    },
  ], stichtag, "tabelle", "Anlage 3 außerhalb 2026-01-01..2027-12-31 in diesem Register nicht hinterlegt (fail-closed null).");

  const anlage3aAerzteTabelle = stichtagAuswahl([
    {
      gueltigAb: "2025-08-01",
      gueltigBis: "2026-05-31",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Stufe 6"],
        zeilen: AVR_BAYERN_ANLAGE3A_AERZTE_20250801,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 3a Entgelttabelle Ärzte gültig ab 01.08.2025 bis 31.05.2026 (PDF Stand 01.01.2027 S. 74, Beschluss ARK-Bayern 25.02.2025).",
    },
    {
      gueltigAb: "2026-06-01",
      gueltigBis: null,
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Stufe 6"],
        zeilen: AVR_BAYERN_ANLAGE3A_AERZTE_20260601,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 3a Entgelttabelle Ärzte gültig ab 01.06.2026 (PDF Stand 01.01.2027 S. 74, Beschluss ARK-Bayern 25.02.2025; jüngster Stand im PDF, keine Folgetabelle enthalten). Hinweis: Gruppe II Stufe 6 druckt das PDF wörtlich 9.698,61 € / 55,76 € (rechnerisch +2,0 % ab 9.508,74 € wären 9.698,91 €, also 55,77 €/h durch 173,92; der PDF-Wert 9.698,61 € ergibt gerundet 55,76 €/h).",
    },
  ], stichtag, "tabelle", "Anlage 3a Ärzte vor 2025-08-01 in diesem Register nicht hinterlegt (fail-closed null).");

  const anlage4JugendhilfeTabelle = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: "2026-12-31",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 84, stufe5NachGesamtMonate: 180 },
        zeilen: AVR_BAYERN_ANLAGE4_20260101,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 4 Anhang Entgelttabelle Jugendhilfe (§ 78f SGB VIII) gültig ab 01.01.2026 (PDF Stand 01.01.2027 S. 79, Beschluss ARK-Bayern 22.07.2025).",
    },
    {
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-06-30",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 84, stufe5NachGesamtMonate: 180 },
        zeilen: AVR_BAYERN_ANLAGE4_20270101,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 4 Entgelttabelle Jugendhilfe gültig ab 01.01.2027 (+2,5 % linear; PDF S. 80, Beschluss ARK-Bayern 17.07.2026). Hinweis: E 10 Stufe 5 druckt das PDF ab 01.01.2027 wörtlich 5.570,24 € / 32,03 € (rechnerisch +2,5 % ab 5.434,68 € wären 5.570,55 €, wie ab 01.07.2027 abgedruckt; beide ergeben gerundet 32,03 €/h durch 173,92).",
    },
    {
      gueltigAb: "2027-07-01",
      gueltigBis: "2027-12-31",
      wert: {
        stufenBezeichnungen: ["Stufe 1", "Stufe 2", "Stufe 3", "Stufe 4", "Stufe 5", "Stufe 6"],
        stufenlaufzeiten: { stufe1Zu2Monate: 12, stufe2Zu3Monate: 24, stufe3Zu4Monate: 60, stufe4Zu5Monate: 72, stufe5Zu6Monate: 60 },
        zeilen: AVR_BAYERN_ANLAGE4_20270701,
      },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 4 Entgelttabelle Jugendhilfe gültig ab 01.07.2027 (neue Stufe 6, Laufzeiten 72/60 Mo.; E 10 Stufe 5 = 5.570,55 €; PDF S. 80, Beschluss ARK-Bayern 17.07.2026).",
    },
  ], stichtag, "tabelle", "Anlage 4 Jugendhilfe außerhalb 2026-01-01..2027-12-31 in diesem Register nicht hinterlegt (fail-closed null).");

  const freieSonntageProMonatSoll = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 2, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 16 Abs. 5 Satz 5 AVR-Bayern (geändert ab 01.01.2026, Beschluss 22.07.2025; PDF S. 20)." },
  ], stichtag, "sonntage_je_monat", "Vor 2026-01-01 wegen Änderungsfußnote § 16 Abs. 5 fail-closed null.");

  const ersatzruhetagFristWochen = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 2, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 16 Abs. 5 Satz 6 AVR-Bayern (innerhalb der folgenden zwei Wochen, außer Heim-/Internatsschulen; PDF S. 20–21)." },
  ], stichtag, "wochen", "Vor 2026-01-01 wegen Änderungsfußnote § 16 Abs. 5 fail-closed null.");

  const schichtMonat = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-02-28", wert: 50, quelle: Q_ARKBY_20250723, hinweis: "Vorwert bis 28.02.2026 laut ARK-Bayern-Pressemitteilung vom 23.07.2025 (Verdoppelung ab 01.03.2026 von 50 € auf 100 €)." },
    { gueltigAb: "2026-03-01", gueltigBis: null, wert: 100, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 38 Abs. 1 Satz 1 AVR-Bayern ab 01.03.2026 (≥ 25 % wechselnde Schichten bzw. geteilter Dienst; PDF S. 33–34)." },
  ], stichtag, "eur_je_monat", "Vor 2026-01-01 nicht hinterlegt (fail-closed null).");

  const schichtMitBdZusatzMonat = stichtagAuswahl([
    { gueltigAb: "2026-03-01", gueltigBis: null, wert: 30, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 38 Abs. 1 Satz 2 AVR-Bayern ab 01.03.2026 zusätzlich zur Schichtzulage bei BD nach § 16 Abs. 10 & Anlage 11 (PDF S. 34)." },
  ], stichtag, "eur_je_monat", "Vor 2026-03-01 im PDF Stand 01.01.2027 nicht ausgewiesen (fail-closed null).");

  const wechselschichtMonat = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: "2026-02-28", wert: 155, quelle: Q_ARKBY_20250723, hinweis: "Vorwert bis 28.02.2026 laut ARK-Bayern-Pressemitteilung vom 23.07.2025 (Erhöhung ab 01.03.2026 von 155 € auf 250 €)." },
    { gueltigAb: "2026-03-01", gueltigBis: null, wert: 250, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 38 Abs. 1a AVR-Bayern ab 01.03.2026 (Wechselschicht i. S. d. § 16 Abs. 12: ≥ 2 Nachtschichten/Mo.; PDF S. 21–22, 34)." },
  ], stichtag, "eur_je_monat", "Vor 2026-01-01 nicht hinterlegt (fail-closed null).");

  const ueberstunden = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: { "EG1-4": 30, "EG5-8": 25, EG9: 20, "EG10-14_EI-EIV": 15 }, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. a AVR-Bayern (PDF S. 34; Änderungsfußnoten 01.01.2026 / 01.01.2027)." },
  ], stichtag, "prozent_staffel", "Vor 2026-01-01 wegen Änderungsfußnote § 39 fail-closed null.");

  const sonntag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: { "EG1-4": 30, "EG5-14_EI-EIV": 25 }, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. b AVR-Bayern (PDF S. 34)." },
  ], stichtag, "prozent_staffel", "Vor 2026-01-01 wegen Änderungsfußnote § 39 fail-closed null.");

  const feiertagWerktag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 35, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. c aa AVR-Bayern inkl. Ostersonntag und Pfingstsonntag (PDF S. 34)." },
  ], stichtag, "prozent", "Vor 2026-01-01 wegen Änderungsfußnote § 39 fail-closed null.");

  const feiertagAmSonntag = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 50, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. c bb AVR-Bayern (PDF S. 34)." },
  ], stichtag, "prozent", "Vor 2026-01-01 wegen Änderungsfußnote § 39 fail-closed null.");

  const nacht = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: { "EG1-9": 25, "EG10-14": 20, mindestEurJeStunde: 3.5 }, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. d & Abs. 2 AVR-Bayern (21:00–06:00 Uhr; kein Bürodienst; Handwerksbetriebe 50 % hiervon; PDF S. 34)." },
  ], stichtag, "prozent_staffel", "Vor 2026-01-01 wegen Änderungsfußnote § 39 fail-closed null.");

  const samstag = stichtagAuswahl([
    { gueltigAb: "2027-01-01", gueltigBis: null, wert: 5, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 39 Abs. 1 Buchst. e AVR-Bayern (13:00–21:00 Uhr; ab 01.01.2027 lt. ARK-Bayern-Beschluss 17.07.2026 / Pressemitteilung 17.07.2026; PDF S. 34)." },
  ], stichtag, "prozent", "Vor 2027-01-01 im PDF Stand 01.01.2027 nicht abgedruckt (Neuregelung auf 5 % erst ab 01.01.2027; fail-closed null).");

  const jahressonderzahlung = stichtagAuswahl([
    { gueltigAb: "2026-01-01", gueltigBis: null, wert: 85, quelle: Q_AVR_BAYERN_2027, hinweis: "§ 40 Abs. 2 AVR-Bayern ab 01.01.2026 (85 v. H. des Juli–September-Durchschnitts; Beschluss 22.07.2025; PDF S. 35)." },
  ], stichtag, "prozent", "Vor 2026-01-01 wegen Änderungsfußnote § 40 fail-closed null.");

  const vertretungszuschlaege = stichtagAuswahl([
    {
      gueltigAb: "2026-01-01",
      gueltigBis: null,
      wert: { stufeI: 30, stufeII: 45, kurzfristigBis72h: 60, maxProMonatSoll: 3, zeitfensterMaxStunden: 2 },
      quelle: Q_AVR_BAYERN_2027,
      hinweis: "Anlage 11 Abschnitt III §§ 1–3 (72-h-Frist ab 01.01.2026, Beschluss 22.07.2025; PDF S. 138–139).",
    },
  ], stichtag, "eur_je_dienst", "Vor 2026-01-01 wegen Inkrafttretensfußnote Anlage 11 III § 3 Abs. 2 fail-closed null.");

  return {
    region: "avr-bayern",
    name: "AVR-Bayern (Diakonisches Werk Bayern / ARK Bayern)",
    regelwerkTyp: "avr_regional_bayern",
    anwendungsbereich: "Diakonische Einrichtungen im Bereich des Diakonischen Werkes Bayern (offizielle korrigierte PDF-Ausgabe Stand 01.01.2027, 218 S.; WP-Download-Manager-Slug lautet noch avr-bayern-stand-21-05-2026).",
    gueltigkeit: {
      stichtag,
      primaerquelleStand: Q_AVR_BAYERN_2027.fassungStand,
      epistemischerStatus: "primaerquelle_teilweise",
    },
    entgeltrunde,
    anlage3Tabelle,
    anlage3aAerzteTabelle,
    anlage4JugendhilfeTabelle,
    jahressonderzahlung,
    arbeitszeit: {
      wochenstundenVollzeit: wertEintrag(40, "stunden_je_woche", Q_AVR_BAYERN_2027, { gueltigAb: "2008-10-01", hinweis: "§ 16 Abs. 1 AVR-Bayern (Schulhausmeister 48 h/Wo.; Vollzeitkorridor per DV 38–42 h/Wo. gem. § 18 Abs. 1; PDF S. 20, 22)." }),
      tagesstundenDurchschnitt: wertEintrag(8, "stunden_je_tag", Q_AVR_BAYERN_2027, { gueltigAb: "2008-10-01", hinweis: "§ 16 Abs. 2 AVR-Bayern (1/5 von 40 h; PDF S. 20)." }),
      stundenteiler: wertEintrag(173.92, "stunden_je_monat", Q_AVR_BAYERN_2027, { hinweis: "§ 33 Abs. 5 Satz 3 AVR-Bayern (4,348 × 40 h; PDF S. 31)." }),
      ausgleichszeitraum: wertEintrag("1_kalenderjahr", "zeitraum", Q_AVR_BAYERN_2027, { gueltigAb: "2008-10-01", hinweis: "§ 16 Abs. 1 Satz 5 & § 20 Abs. 2 AVR-Bayern (PDF S. 20, 22)." }),
      freieSonntageProMonatSoll,
      ersatzruhetagFristWochen,
      dienstplanBekanntgabe: wertEintrag("15_des_vormonats", "frist", Q_AVR_BAYERN_2027, { gueltigAb: "2012-04-01", hinweis: "§ 16 Abs. 6a AVR-Bayern (Monatsplan: 15. des Vormonats; 4-Wochen-Plan: 2 Wochen vorher; PDF S. 21)." }),
    },
    ruhezeitUndPausen: {
      ruhezeitStunden: wertEintrag(11, "stunden", Q_AVR_BAYERN_2027, { gueltigAb: "2017-05-01", hinweis: "§ 19 Abs. 1 AVR-Bayern verweist ausdrücklich auf § 5 ArbZG (mindestens 11 h; DV nach § 7 Abs. 1 Nr. 2/3, Abs. 2 Nr. 3 ArbZG zulässig; PDF S. 22)." }),
      pausenRegel: wertEintrag("gesetzlich_arbzg_4", "verweis", Q_AVR_BAYERN_2027, { gueltigAb: "2017-05-01", hinweis: "§ 19 Abs. 1–3 AVR-Bayern (mindestens gem. § 4 ArbZG; Kurzpausen bezahlt, wenn Arbeitsplatz nicht verlassen werden kann; PDF S. 22)." }),
    },
    nachtfenster: {
      von: wertEintrag("21:00", "uhrzeit", Q_AVR_BAYERN_2027, { hinweis: "§ 16 Abs. 9 AVR-Bayern (PDF S. 21)." }),
      bis: wertEintrag("06:00", "uhrzeit", Q_AVR_BAYERN_2027),
    },
    zuschlaege: {
      ueberstunden,
      sonntag,
      feiertagWerktag,
      feiertagAmSonntag,
      nacht,
      samstag,
    },
    schichtzulagen: {
      schichtMonat,
      schichtMitBdZusatzMonat,
      wechselschichtMonat,
      vertretungszuschlaege,
    },
    bereitschaftUndRufbereitschaft: {
      anlage: "Anlage 11 (Abschnitte I–III)",
      stufenAllgemein: wertEintrag(
        [
          { stufe: "A", einsatzanteilVon: 0, einsatzanteilBis: 10, faktor: 0.40 },
          { stufe: "B", einsatzanteilVon: 10, einsatzanteilBis: 25, faktor: 0.50 },
          { stufe: "C", einsatzanteilVon: 25, einsatzanteilBis: 40, faktor: 0.65 },
          { stufe: "D", einsatzanteilVon: 40, einsatzanteilBis: 49, faktor: 0.80 },
        ],
        "faktor_staffel",
        Q_AVR_BAYERN_2027,
        { gueltigAb: "2023-01-01", hinweis: "Anlage 11 Abschn. I § 2 Abs. 1 (PDF S. 134): Zuschlag ab 9. BD/Mo. +10 %, ab 13. BD/Mo. weitere +10 %; A→B bei > 3× nächtl. Einsatz 22–06 Uhr." },
      ),
      heimeTechnikSonstigeFaktor: wertEintrag(0.25, "faktor", Q_AVR_BAYERN_2027, { gueltigAb: "2023-01-01", hinweis: "Anlage 11 Abschn. I § 2 Abs. 1 UAbs. 4 (PDF S. 134): +15 % ab 9. BD/Mo." }),
      maxBdProJahr: wertEintrag({ standard: 65, mitDv: 96, antrittspraemieAb66Eur: 18 }, "objekt", Q_AVR_BAYERN_2027, { gueltigAb: "2024-03-01", hinweis: "Anlage 11 Abschn. I § 1 Abs. 3 (PDF S. 133; Teilzeit anteilig gerundet seit 01.03.2024)." }),
      freizeitausgleichMonate: wertEintrag(6, "monate", Q_AVR_BAYERN_2027, { gueltigAb: "2023-01-01", hinweis: "Anlage 11 Abschn. I § 3 Abs. 2 (PDF S. 134)." }),
      maxDienststunden: wertEintrag({ standard: 16, pflegeBetreuungDv: 24, optOutWochenSchnittMax: 58 }, "objekt", Q_AVR_BAYERN_2027, { gueltigAb: "2023-01-01", hinweis: "Anlage 11 Abschn. I §§ 4–6 (PDF S. 135–136)." }),
      rufbereitschaftFaktor: wertEintrag(0.125, "faktor", Q_AVR_BAYERN_2027, { gueltigAb: "2023-01-01", hinweis: "Anlage 11 Abschn. II §§ 1–3 (PDF S. 137–138): 12,5 %, 3 h Garantie außerhalb, max. 12/Mo., Ruhezeitkürzung ≤ ½ binnen 12 Mo." }),
    },
    urlaub: {
      erholungsurlaub5TageWoche: wertEintrag(30, "arbeitstage_je_jahr", Q_AVR_BAYERN_2027, { gueltigAb: "2013-01-01", hinweis: "§ 28 Abs. 2 AVR-Bayern (Übertragung bis 30.04. gem. Abs. 5; PDF S. 28)." }),
      zusatzurlaubNachtStaffel: wertEintrag(
        { stunden: [110, 220, 330, 450], tage: [1, 2, 3, 4], bdNachtFaktor: 0.5, rufbereitschaftBeruecksichtigt: false },
        "objekt",
        Q_AVR_BAYERN_2027,
        { gueltigAb: "2010-01-01", hinweis: "§ 29 Abs. 1–2 AVR-Bayern (Vorjahresbemessung; PDF S. 28–29)." },
      ),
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
  "avr-bayern": baueAvrBayern,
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
