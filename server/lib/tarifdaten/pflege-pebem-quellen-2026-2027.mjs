/* ==========================================================================
   PFLEGE / § 113c SGB XI (PeBeM) — Verifizierte Bundesquellen 2026→2027

   Streng quellengebunden und fail-closed:
     - Enthält ausschließlich bundesrechtlich verifizierte Kerndaten aus
       § 113c SGB XI Abs. 1–8, Abgrenzung zu § 43b SGB XI / § 53b SGB XI
       sowie strikte Trennung zur ambulanten Pflege (FN-12).
     - Die Personalanhaltswerte nach § 113c Abs. 1 SGB XI sind OBERGRENZEN
       (VZÄ je Pflegebedürftigem) für Pflegesatzvereinbarungen in
       vollstationären Pflegeeinrichtungen — KEINE Mindestpersonalausstattung
       und KEINE bundeseinheitliche Mindest-Fachkraftquote!
     - Landesrahmenverträge (§ 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI) aller
       16 Bundesländer bleiben ausdrücklich null / vorläufig, solange keine
       verbindlichen Landesanhänge vorliegen. Keine erfundenen Länderwerte!
     - Sämtliche Einträge tragen epistemische Marker und erzeugen niemals
       eine harte Besetzungssperre (sperrt: false).
   ========================================================================== */

export const PEBEM_QUELLEN_STAND = "2026-12-27";

export const PEBEM_EPISTEMISCHE_MARKER = Object.freeze({
  PRIMAERQUELLE_VERIFIZIERT: "primaerquelle_verifiziert",
  METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN: "metadaten_verifiziert_volltext_offen",
  RECHNERISCH_ABGELEITET: "rechnerisch_abgeleitet",
  OFFEN_LANDESRECHTLICH: "offen_landesrechtlich",
  NICHT_ANWENDBAR_FN12: "nicht_anwendbar_fn12",
});

export const PEBEM_BUNDESLAND_CODES = Object.freeze([
  "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV",
  "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
]);

/**
 * Offizielle Rechtsquellen und Begleitdokumente (nur verifizierte https://-URLs;
 * keine Redirect-Links, keine unbestätigten PDF-Tiefenpfade).
 */
export const PEBEM_RECHTSQUELLEN_2026_2027 = Object.freeze([
  Object.freeze({
    id: "sgb11-113c",
    titel: "§ 113c SGB XI — Personalbemessung in vollstationären Pflegeeinrichtungen",
    herausgeber: "Bundesministerium der Justiz / Bundesamt für Justiz",
    rechtsgrundlage: "§ 113c SGB XI",
    bgbl: "GVWG Art. 2 (BGBl. 2021 I S. 2754); PUEG (BGBl. 2023 I Nr. 155); PflStudStG (BGBl. 2023 I Nr. 359)",
    url: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    inkraftSeit: "2023-07-01",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
    volltextZugang: "suchindex_primaerquelle_abgeglichen",
    hinweis: "Bundesrechtliche Obergrenzen (Abs. 1), Überschreitungen (Abs. 2), Übergangsregelung bis 31.12.2026 (Abs. 3), Empfehlungen (Abs. 4), LRV-Untergrenzen (Abs. 5), Zuschlag-Überführung bis 31.12.2025 (Abs. 6), Überprüfung (Abs. 7) und Berichtspflichten (Abs. 8).",
  }),
  Object.freeze({
    id: "sgb11-113c-buzer-historie",
    titel: "§ 113c SGB XI — Änderungs- und Fassungshistorie (inkl. PflegeBefEG / PflFAssG)",
    herausgeber: "buzer.de (Synopse Bundesgesetzblatt)",
    rechtsgrundlage: "§ 113c SGB XI",
    bgbl: "BGBl. 2025 I Nr. 259 (PflFAssG); BGBl. 2025 I Nr. 371 (PflegeBefEG)",
    url: "https://www.buzer.de/gesetz/4851/",
    inkraftSeit: "2026-01-01",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN,
    volltextZugang: "metadaten_und_synopsen_auszuege",
    hinweis: "Dokumentiert das Umfeld der Änderungen ab 01.01.2026 (PflegeBefEG, ausgefertigt 22.12.2025, verkündet 29.12.2025) und ab 01.01.2027 (PflFAssG, Gesetz vom 28.10.2025, verkündet 31.10.2025). Volltextsynopse der Einzelartikel im Bundesgesetzblatt bleibt extern nachzuprüfen.",
  }),
  Object.freeze({
    id: "sgb11-43b",
    titel: "§ 43b SGB XI — Inhalt der Leistung (zusätzliche Betreuung und Aktivierung)",
    herausgeber: "Bundesministerium der Justiz / Bundesamt für Justiz",
    rechtsgrundlage: "§ 43b SGB XI i. V. m. § 84 Abs. 8 und § 85 Abs. 8 SGB XI",
    bgbl: "PSG II (BGBl. 2015 I S. 2424)",
    url: "https://www.gesetze-im-internet.de/sgb_11/__43b.html",
    inkraftSeit: "2017-01-01",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
    volltextZugang: "wortlaut_abgeglichen",
    hinweis: "Eigenständige zusätzliche Betreuung und Aktivierung; streng getrennt von den regulären Pflege-/Betreuungspersonal-Anhaltswerten nach § 113c Abs. 1 SGB XI (kein Einbezug in Pflege- oder Fachkraftzählung).",
  }),
  Object.freeze({
    id: "gkv-sv-empfehlungen-113c",
    titel: "Gemeinsame Empfehlungen nach § 113c Abs. 4 SGB XI zum Inhalt der Rahmenverträge nach § 75 Abs. 1 SGB XI i. V. m. § 113c Abs. 5 SGB XI",
    herausgeber: "GKV-Spitzenverband und Vereinigungen der Träger der Pflegeeinrichtungen auf Bundesebene",
    rechtsgrundlage: "§ 113c Abs. 4 i. V. m. § 75 Abs. 1 und § 113c Abs. 5 SGB XI",
    bgbl: null,
    url: "https://www.gkv-spitzenverband.de/pflegeversicherung/richtlinien_vereinbarungen_empfehlungen/richtlinien_vereinbarungen_empfehlungen.jsp",
    inkraftSeit: "2023-07-01",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN,
    volltextZugang: "pdf_nicht_direkt_eingelesen",
    hinweis: "Beschluss/Veröffentlichung Februar 2023, Geltung im Wesentlichen ab 01.07.2023. Konkreter PDF-Volltext und Anlagen wurden in dieser Sitzung nicht maschinell eingelesen.",
  }),
  Object.freeze({
    id: "gkv-sv-betreuungskraefte-rl-53b",
    titel: "Betreuungskräfte-Richtlinien nach § 53b SGB XI (vormals § 87b / § 53c SGB XI)",
    herausgeber: "GKV-Spitzenverband (Genehmigung durch BMG)",
    rechtsgrundlage: "§ 53b SGB XI i. V. m. § 43b SGB XI",
    bgbl: null,
    url: "https://www.gkv-spitzenverband.de/pflegeversicherung/richtlinien_vereinbarungen_empfehlungen/richtlinien_vereinbarungen_empfehlungen.jsp",
    inkraftSeit: "2022-11-22",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN,
    volltextZugang: "pdf_nicht_direkt_eingelesen",
    hinweis: "Beschlussfassung 19.08.2008, zuletzt angepasst am 21.10.2022, Genehmigung BMG 21.11.2022, Inkrafttreten 22.11.2022. PDF-Volltext nicht direkt eingelesen.",
  }),
  Object.freeze({
    id: "rothgang-pebem-2020",
    titel: "Abschlussbericht: Entwicklung und Erprobung eines wissenschaftlich fundierten Verfahrens zur einheitlichen Bemessung des Personalbedarfs in Pflegeeinrichtungen nach § 113c SGB XI (PeBeM)",
    herausgeber: "Prof. Dr. Heinz Rothgang, Universität Bremen (SOCIUM/IPP/iaw/KKSB) im Auftrag der Vertragspartner nach § 113 SGB XI",
    rechtsgrundlage: "§ 113c SGB XI (Auftrag nach PSG II)",
    bgbl: null,
    url: "https://www.gs-qsa-pflege.de/wp-content/uploads/2020/09/Abschlussbericht_PeBeM.pdf",
    inkraftSeit: null,
    stand: "2020-08-01",
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN,
    volltextZugang: "pdf_nicht_direkt_eingelesen",
    hinweis: "Wissenschaftliche Grundlage des PeBeM-Verfahrens (August 2020, veröffentlicht September 2020). PDF-Volltext wurde in dieser Sitzung nicht direkt eingelesen.",
  }),
  Object.freeze({
    id: "pflfassg-2025",
    titel: "Gesetz über die Einführung einer bundeseinheitlichen Pflegefachassistenzausbildung (Pflegefachassistenzgesetz — PflFAssG)",
    herausgeber: "Bundesgesetzblatt",
    rechtsgrundlage: "PflFAssG (Art. 1 des Gesetzes vom 28.10.2025); Bestandsschutz § 50 PflFAssG",
    bgbl: "BGBl. 2025 I Nr. 259 (verkündet am 31.10.2025)",
    url: "https://www.buzer.de/gesetz/17181/l.htm",
    inkraftSeit: "2027-01-01",
    stand: PEBEM_QUELLEN_STAND,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.METADATEN_VERIFIZIERT_VOLLTEXT_OFFEN,
    volltextZugang: "metadaten_verifiziert_volltext_offen",
    hinweis: "Bundeseinheitliche 18-monatige Pflegefachassistenzausbildung ab 01.01.2027 für die mittlere Qualifikationsstufe (§ 113c Abs. 1 Nr. 2 SGB XI) inkl. Bestandsschutz bisheriger landesrechtlicher Abschlüsse (§ 50 PflFAssG). Einzelartikel im BGBl. extern nachzuprüfen.",
  }),
]);

/**
 * Die drei bundesrechtlichen Qualifikationsstufen nach § 113c Abs. 1 SGB XI.
 * Höher qualifiziertes Personal kann auf Stellen niedrigerer Stufen eingesetzt
 * werden — umgekehrt niemals. Betreuungskräfte nach § 43b SGB XI gehören NICHT dazu.
 */
export const PEBEM_QUALIFIKATIONSSTUFEN = Object.freeze({
  hilfskraftOhneAusbildung: Object.freeze({
    key: "hilfskraftOhneAusbildung",
    absatzNr: "§ 113c Abs. 1 Nr. 1 SGB XI",
    bezeichnung: "Hilfskraftpersonal ohne Ausbildung",
    pebemQualifikationsniveaus: "QN 1–2",
    mappingModulGruppe: "sonstige",
    ab2027Hinweis: "Numerische Anhaltswerte unverändert; Übergangsregelung nach § 113c Abs. 3 SGB XI für über die Mindestausstattung hinausgehende Stellen endet am 31.12.2026 (Ausbildungsbeginn-Ausnahme bis 30.12.2028 für langjährig erfahrene Kräfte).",
  }),
  assistenzMinEinJahr: Object.freeze({
    key: "assistenzMinEinJahr",
    absatzNr: "§ 113c Abs. 1 Nr. 2 SGB XI",
    bezeichnung: "Pflegehilfskraft-/Assistenzpersonal mit mindestens einjähriger Ausbildung",
    pebemQualifikationsniveaus: "QN 3",
    mappingModulGruppe: "assistenz",
    ab2027Hinweis: "Ab 01.01.2027 Einbettung der bundeseinheitlichen Pflegefachassistenzausbildung nach PflFAssG (BGBl. 2025 I Nr. 259) mit Bestandsschutz nach § 50 PflFAssG für bisherige landesrechtliche Abschlüsse.",
  }),
  fachkraft: Object.freeze({
    key: "fachkraft",
    absatzNr: "§ 113c Abs. 1 Nr. 3 SGB XI",
    bezeichnung: "Fachkraftpersonal (Pflegefachkräfte)",
    pebemQualifikationsniveaus: "QN 4+",
    mappingModulGruppe: "fachkraft",
    ab2027Hinweis: "Anhaltswerte unverändert; Befugniserweiterungen nach PflegeBefEG (BGBl. 2025 I Nr. 371, in Kraft 01.01.2026) beachten.",
  }),
});

/**
 * Bundesrechtliche Personalanhaltswerte nach § 113c Abs. 1 SGB XI in VZÄ je
 * Pflegebedürftigem (OBERGRENZEN für Pflegesatzvereinbarungen in vollstationären
 * Pflegeeinrichtungen).
 *
 * WICHTIG:
 *   - `gesamtVzaeObergrenzeJePg` und `abgeleiteterFachkraftAnteilObergrenzeJePg`
 *     sind rein rechnerisch aus den gesetzlichen Obergrenzen abgeleitet.
 *   - Sie stellen KEINE verbindliche Mindestpersonalausstattung und KEINE
 *     bundeseinheitliche Mindest-Fachkraftquote dar!
 */
export const PEBEM_BUNDESANHALTSWERTE_S113C = Object.freeze({
  rechtsgrundlage: "§ 113c Abs. 1 SGB XI",
  rechtscharakter: "bundesrechtliche_obergrenze_vzae",
  einheit: "VZÄ je Pflegebedürftigem (Obergrenze)",
  versorgungsformGeltung: "vollstationaer",
  quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
  epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
  hilfskraftOhneAusbildung: Object.freeze({
    pg1: 0.0872,
    pg2: 0.1202,
    pg3: 0.1449,
    pg4: 0.1627,
    pg5: 0.1758,
  }),
  assistenzMinEinJahr: Object.freeze({
    pg1: 0.0564,
    pg2: 0.0675,
    pg3: 0.1074,
    pg4: 0.1413,
    pg5: 0.1102,
  }),
  fachkraft: Object.freeze({
    pg1: 0.077,
    pg2: 0.1037,
    pg3: 0.1551,
    pg4: 0.2463,
    pg5: 0.3842,
  }),
  gesamtVzaeObergrenzeJePg: Object.freeze({
    pg1: 0.2206,
    pg2: 0.2914,
    pg3: 0.4074,
    pg4: 0.5503,
    pg5: 0.6702,
  }),
  abgeleiteterFachkraftAnteilObergrenzeJePg: Object.freeze({
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.RECHNERISCH_ABGELEITET,
    verbindlicheMindestQuote: false,
    hinweis: "Rein arithmetisches Verhältnis Fachkraft-Obergrenze / Gesamt-Obergrenze je Pflegegrad — keine gesetzliche Mindest-Fachkraftquote.",
    pg1: 0.349,
    pg2: 0.3559,
    pg3: 0.3807,
    pg4: 0.4476,
    pg5: 0.5733,
  }),
});

/** Strukturierte Übersicht der Absätze 1–8 des § 113c SGB XI (2026→2027). */
export const PEBEM_S113C_ABSATZ_UEBERSICHT = Object.freeze({
  abs1: "Bundeseinheitliche Personalanhaltswerte (VZÄ je Pflegebedürftigem) als Obergrenze für Pflegesatzvereinbarungen in vollstationären Pflegeeinrichtungen nach PG 1–5 und drei Qualifikationsstufen (Nr. 1–3).",
  abs2: "Ausnahmen/Überschreitungen der Anhaltswerte: Bestandsschutz aus bestehender Pflegesatzvereinbarung oder Landesrahmenvertrag (Stand 30.06.2023) sowie sachliche Gründe (z. B. Personalpools/Ausfallkonzepte, Modellvorhaben § 8 Abs. 3b SGB XI).",
  abs3: "Übergangsregelung bis 31.12.2026 für Stellenanteile oberhalb der Mindestpersonalausstattung nach Abs. 5 Nr. 1; bis 31.12.2026 besetzte Stellenanteile ab 01.01.2027 zusätzlich zu Abs. 1 Nr. 2 vereinbarungsfähig; Ausbildungsbeginn-Gleichstellung bis spätestens 30.12.2028 bei mind. 5 Jahren Tätigkeit in mind. hälftiger Vollzeit.",
  abs4: "Gemeinsame Empfehlungen des GKV-Spitzenverbandes und der Trägervereinigungen auf Bundesebene (Februar 2023, Geltung i. W. ab 01.07.2023) zum Inhalt der Landesrahmenverträge.",
  abs5: "Landesrahmenverträge nach § 75 Abs. 1 SGB XI legen die mindestens zu vereinbarende personelle Ausstattung (Untergrenze) fest — länderspezifisch, hier nicht vorbelegt.",
  abs6: "Keine Neuanträge auf alte Vergütungszuschläge (§ 8 Abs. 6 SGB XI a. F.) ab 01.07.2023; Überführung bisheriger Zuschläge in reguläre Pflegesätze spätestens bis 31.12.2025.",
  abs7: "Zweijährige Prüfung durch das BMG (erstmals 2025) auf Anpassungsbedarf von Abs. 1 und Mindestausstattungsgrundlagen anhand wissenschaftlicher Begleitung (§ 8 Abs. 3b SGB XI) und Berichten nach Abs. 8.",
  abs8: "Berichtspflicht GKV-Spitzenverband an BMG (erstmals zum 30.06.2025 für Stichtag 01.05.2025, danach alle zwei Jahre beginnend 31.12.2026 für Stichtag 01.11.); Zielwerte-Bekanntmachung durch BMG im Bundesanzeiger (erstmals 30.06.2024, danach zweijährig ab 31.12.2025).",
});

/** Strikte Trennung der zusätzlichen Betreuung (§ 43b / § 53b SGB XI) von § 113c. */
export const PEBEM_S43B_ABGRENZUNG = Object.freeze({
  rechtsgrundlage: "§ 43b SGB XI i. V. m. § 84 Abs. 8 / § 85 Abs. 8 SGB XI",
  richtlinie: "Betreuungskräfte-RL nach § 53b SGB XI (Stand Beschluss 21.10.2022, BMG-Genehmigung 21.11.2022, in Kraft 22.11.2022)",
  quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__43b.html",
  in113cAnhaltswertenEnthalten: false,
  inFachkraftquoteZaehlbar: false,
  inPflegekraefteZaehlbar: false,
  schluesselBundeseinheitlich: null,
  schluesselHinweis: "Gesonderter Vergütungszuschlag nach § 84 Abs. 8 / § 85 Abs. 8 SGB XI (in der Regel 1 VZÄ je 20 Pflegebedürftige bzw. 5 % der Personalaufwendungen als Finanzierungsmaßstab; anteilige Stellen/Abweichungen vereinbarungsabhängig — kein starrer § 113c-Personalschlüssel, niemals in § 113c eingerechnet).",
  epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
});

/** Strikte Trennung der ambulanten und nicht vollstationären Versorgung (FN-12). */
export const PEBEM_AMBULANT_FN12_ABGRENZUNG = Object.freeze({
  code: "FN-12",
  anwendbarAufS113c: false,
  nichtAnwendbareFormen: Object.freeze([
    "ambulant",
    "teilstationaer",
    "tagespflege",
    "nachtpflege",
    "gemischt",
    "beides",
  ]),
  rechtsgrundlage: "Landesrahmenvertrag nach § 75 Abs. 1 SGB XI (ambulant / teilstationär)",
  hinweis: "§ 113c SGB XI gilt ausschließlich für vollstationäre Pflegeeinrichtungen. Ambulante, teilstationäre und gemischte Versorgungsformen dürfen niemals mit vollstationären PeBeM-Werten vermischt werden.",
  epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.NICHT_ANWENDBAR_FN12,
});

/**
 * Status aller 16 Landesrahmenverträge (§ 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI).
 * Bewusst KEINE erfundenen Länder-Mindestwerte oder Quoten!
 */
export const PEBEM_BUNDESLAENDER_LRV_STATUS = Object.freeze(
  Object.fromEntries(
    PEBEM_BUNDESLAND_CODES.map((code) => [
      code,
      Object.freeze({
        bundesland: code,
        rechtsgrundlage: "Landesrahmenvertrag nach § 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI",
        mindestPersonalausstattung: null,
        fachkraftAnteilZiel: null,
        lrvFundstelle: null,
        lrvStand: null,
        lrvQuellenUrl: null,
        pruefstatus: "vorlaeufig",
        epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.OFFEN_LANDESRECHTLICH,
        offenerNachweis: true,
        sperrt: false,
        statusEmpfehlung: "kundenspezifisch_lrv_kein_globaler_blocker",
        hinweis: `Landesrahmenvertrag (${code}) ist hier nicht hinterlegt — Mindestpersonalausstattung und etwaige Fachkraft-Zielwerte sind einrichtungs- und landesspezifisch extern zu prüfen.`,
      }),
    ]),
  ),
);

const BUNDES_ANHALTSWERTE_GESAMT = PEBEM_BUNDESANHALTSWERTE_S113C.gesamtVzaeObergrenzeJePg;
const BUNDES_ANHALTSWERTE_QUAL = Object.freeze({
  hilfskraftOhneAusbildung: PEBEM_BUNDESANHALTSWERTE_S113C.hilfskraftOhneAusbildung,
  assistenzMinEinJahr: PEBEM_BUNDESANHALTSWERTE_S113C.assistenzMinEinJahr,
  fachkraft: PEBEM_BUNDESANHALTSWERTE_S113C.fachkraft,
});
const BUNDES_MAPPING_NIVEAUS = Object.freeze({
  hilfskraftOhneAusbildung: "sonstige",
  assistenzMinEinJahr: "assistenz",
  fachkraft: "fachkraft",
  betreuungS43b: null,
});

/**
 * Versionierte Bundes-Referenzfassungen 2026→2027 (append-only).
 *
 * Hinweis zu pruefstatus:
 *   Obwohl die 15 gesetzlichen VZÄ-Obergrenzen aus § 113c Abs. 1 SGB XI
 *   primärquellenabgeglichen sind (`epistemischerStatus: "primaerquelle_verifiziert"`),
 *   bleibt `pruefstatus` bewusst `"vorlaeufig"` (`geprueftAm: null`), weil
 *   die landesrechtlichen Mindestausstattungen (§ 75 Abs. 1 i. V. m. § 113c Abs. 5)
 *   und PDF-Volltexte extern durch den Betreiber zu prüfen/freizugeben sind.
 *   Ergänzend bleibt `PEBEM_STANDARD_VERSIONEN[0]` unverändert `anhaltswerte: null`.
 */
export const PEBEM_BUNDESVERSIONEN_2026_2027 = Object.freeze([
  Object.freeze({
    version: "113c-bund-2026",
    gueltigVon: "2026-01-01",
    gueltigBis: "2026-12-31",
    bundesland: null,
    quelle: "§ 113c Abs. 1–8 SGB XI (PeBeM-Bundesobergrenzen 2026)",
    fundstelle: "§ 113c Abs. 1 Nr. 1–3 SGB XI; Übergangsregelung Abs. 3 bis 31.12.2026; PflegeBefEG (BGBl. 2025 I Nr. 371)",
    quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    stand: PEBEM_QUELLEN_STAND,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
    rechtscharakter: "bundesrechtliche_obergrenze_vzae",
    uebergangAbs3Aktiv: true,
    pflegefachassistenzGesetzAktiv: false,
    ausbildungsfristAbs3Bis: "2028-12-30",
    mappingNiveaus: BUNDES_MAPPING_NIVEAUS,
    anhaltswerte: BUNDES_ANHALTSWERTE_GESAMT,
    anhaltswerteNachQualifikation: BUNDES_ANHALTSWERTE_QUAL,
    fachkraftAnteilZiel: null,
    hinweis: "Bundesrechtliche VZÄ-Obergrenzen (keine Mindestpersonalausstattung, keine Mindest-Fachkraftquote). Übergangsregelung § 113c Abs. 3 SGB XI läuft am 31.12.2026 aus. Landesrahmenvertrag (§ 75 Abs. 1 SGB XI) bleibt offen.",
  }),
  Object.freeze({
    version: "113c-bund-2027",
    gueltigVon: "2027-01-01",
    gueltigBis: null,
    bundesland: null,
    quelle: "§ 113c Abs. 1–8 SGB XI (PeBeM-Bundesobergrenzen ab 2027)",
    fundstelle: "§ 113c Abs. 1 Nr. 1–3 SGB XI; nach Ablauf Abs. 3-Übergangsfrist (31.12.2026); PflFAssG (BGBl. 2025 I Nr. 259, § 50 Bestandsschutz)",
    quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    stand: PEBEM_QUELLEN_STAND,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    epistemischerStatus: PEBEM_EPISTEMISCHE_MARKER.PRIMAERQUELLE_VERIFIZIERT,
    rechtscharakter: "bundesrechtliche_obergrenze_vzae",
    uebergangAbs3Aktiv: false,
    pflegefachassistenzGesetzAktiv: true,
    ausbildungsfristAbs3Bis: "2028-12-30",
    mappingNiveaus: BUNDES_MAPPING_NIVEAUS,
    anhaltswerte: BUNDES_ANHALTSWERTE_GESAMT,
    anhaltswerteNachQualifikation: BUNDES_ANHALTSWERTE_QUAL,
    fachkraftAnteilZiel: null,
    hinweis: "Numerische Obergrenzen nach § 113c Abs. 1 SGB XI unverändert fortgeführt; ab 01.01.2027 gelten Bestands-/Ausbildungsregelungen nach Abs. 3 (Ausbildungsbeginn bis 30.12.2028) sowie das PflFAssG für Nr. 2. Landesrahmenvertrag (§ 75 Abs. 1 SGB XI) bleibt offen.",
  }),
]);

/**
 * Exakte Metadaten zu Dokumenten, deren Volltext/Anlagen in dieser Sitzung
 * nicht direkt maschinell eingelesen werden konnten.
 */
export const PEBEM_INACCESSIBLE_DOKUMENTE = Object.freeze([
  Object.freeze({
    id: "dok-gkv-empf-113c",
    titel: "Gemeinsame Empfehlungen nach § 113c Abs. 4 SGB XI zum Inhalt der Rahmenverträge nach § 75 Abs. 1 SGB XI i. V. m. § 113c Abs. 5 SGB XI",
    herausgeber: "GKV-Spitzenverband / Bundesverbände der Pflegekassen & Einrichtungsträger",
    datum: "2023-02 (Geltung i. W. ab 2023-07-01)",
    portalUrl: "https://www.gkv-spitzenverband.de/pflegeversicherung/richtlinien_vereinbarungen_empfehlungen/richtlinien_vereinbarungen_empfehlungen.jsp",
    grund: "Kein direkter PDF-Volltextabruf in dieser Arbeitsumgebung (nur Suchindex-Metadaten).",
    offenerPruefbedarf: "Anrechnung von Sonderfunktionen, Bestandsschutz-Berechnungsformeln und Anlagen im Wortlaut prüfen.",
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
  }),
  Object.freeze({
    id: "dok-gkv-bk-rl-53b",
    titel: "Betreuungskräfte-Richtlinien nach § 53b SGB XI",
    herausgeber: "GKV-Spitzenverband (Genehmigung BMG)",
    datum: "2022-10-21 (genehmigt 2022-11-21, in Kraft 2022-11-22)",
    portalUrl: "https://www.gkv-spitzenverband.de/pflegeversicherung/richtlinien_vereinbarungen_empfehlungen/richtlinien_vereinbarungen_empfehlungen.jsp",
    grund: "Kein direkter PDF-Volltextabruf in dieser Arbeitsumgebung (nur Suchindex-Metadaten).",
    offenerPruefbedarf: "Aktuelle Fassung inkl. etwaiger Anpassungen 2025/2026 und Abgrenzungskatalog zu hauswirtschaftlichen/pflegerischen Tätigkeiten prüfen.",
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
  }),
  Object.freeze({
    id: "dok-rothgang-pebem-2020",
    titel: "Abschlussbericht PeBeM (Universität Bremen, Prof. Dr. Heinz Rothgang)",
    herausgeber: "Universität Bremen / Geschäftsstelle Qualitätsausschuss Pflege",
    datum: "2020-08 (PDF-Upload 2020-09)",
    portalUrl: "https://www.gs-qsa-pflege.de/wp-content/uploads/2020/09/Abschlussbericht_PeBeM.pdf",
    grund: "Kein direkter PDF-Volltextabruf in dieser Arbeitsumgebung.",
    offenerPruefbedarf: "Methodik für Schicht-/Ausfallzeiten und etwaige Folgestudien nach § 8 Abs. 3b SGB XI verifizieren.",
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
  }),
  Object.freeze({
    id: "dok-banz-zielwerte-113c-abs8",
    titel: "Bundesanzeiger-Bekanntmachungen der Zielwerte nach § 113c Abs. 8 SGB XI sowie GKV-SV-Berichte 2025/2026",
    herausgeber: "Bundesministerium für Gesundheit / GKV-Spitzenverband",
    datum: "ab 2024-06-30 / 2025-06-30 / 2025-12-31 / 2026-12-31",
    portalUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    grund: "Konkrete Bundesanzeiger-Nummern und veröffentlichte Länder-Tabellen nicht direkt abrufbar.",
    offenerPruefbedarf: "Veröffentlichte Zielwerte zum 31.12.2025 und Bericht zum 31.12.2026 (Stichtag 01.11.2026) prüfen.",
    sperrt: false,
    statusEmpfehlung: "wiedervorlage_kein_globaler_blocker",
  }),
  Object.freeze({
    id: "dok-bgbl-2025-259-371",
    titel: "BGBl. 2025 I Nr. 259 (PflFAssG) und BGBl. 2025 I Nr. 371 (PflegeBefEG) — Einzelartikel-Synopse zu § 113c SGB XI",
    herausgeber: "Bundesanzeiger Verlag / Bundesamt für Justiz",
    datum: "2025-10-31 / 2025-12-29",
    portalUrl: "https://www.buzer.de/gesetz/4851/",
    grund: "Vollständige BGBl-PDF-Fassungen nicht direkt eingelesen.",
    offenerPruefbedarf: "Exakte Artikelnummern und Wortlautänderungen in § 113c Abs. 1 Nr. 2, Abs. 3 und Abs. 8 SGB XI im amtlichen BGBl. abgleichen.",
    sperrt: false,
    statusEmpfehlung: "hinweis_kein_globaler_blocker",
  }),
  Object.freeze({
    id: "dok-lrv-16-laender",
    titel: "Landesrahmenverträge nach § 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI (alle 16 Bundesländer)",
    herausgeber: "Landesverbände der Pflegekassen und Trägervereinigungen je Bundesland",
    datum: "landesspezifisch (2023–2027)",
    portalUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    grund: "Länderspezifische Vertragsfassungen, Mindestpersonaluntergrenzen und Fachkraftquoten variieren und sind nicht zentral maschinenlesbar veröffentlicht.",
    offenerPruefbedarf: "Für jedes Pilot-Bundesland gültigen LRV und ggf. Landesheimrecht (WTG/LTPG/etc.) einbinden und freigeben.",
    sperrt: false,
    statusEmpfehlung: "kundenspezifisch_lrv_kein_globaler_blocker",
  }),
]);

/**
 * Abgrenzung zu Krankenhaus-Personalvorgaben 2026 (SGB V / PpUGV / PPBV):
 * Betrifft ausschließlich Krankenhäuser, nicht vollstationäre Pflegeeinrichtungen
 * nach § 113c SGB XI (rein faktischer Verweis ohne Rechenwirkung).
 */
export const PEBEM_KRANKENHAUS_ABGRENZUNG_2026 = Object.freeze({
  nichtBetroffenS113c: true,
  stand: PEBEM_QUELLEN_STAND,
  ppbvPpr20: Object.freeze({
    status: "aufgehoben",
    aufgehobenAb: "2026-07-30",
    rechtsgrundlage: "GKV-Beitragssatzstabilisierungsgesetz (§ 137k SGB V auf Generalklausel reduziert; §§ 137l–137n SGB V gestrichen)",
    hinweis: "Pflegepersonalbemessungsverordnung (PPBV / PPR 2.0) ab 30.07.2026 aufgehoben; betrifft nur Krankenhäuser (SGB V), keine Auswirkung auf § 113c SGB XI.",
  }),
  ppugv7AendV: Object.freeze({
    status: "in_kraft",
    bgbl: "BGBl. 2026 I Nr. 334",
    verkuendetAm: "2026-11-09",
    inkraftAb: "2026-11-10",
    url: "https://www.recht.bund.de/eli/bund/bgbl-1/2026/334",
    inhalt: "Anpassung von § 6 Abs. 4 Satz 2 PpUGV sowie der Anlage zu § 3 Abs. 1 PpUGV (aG-DRG-System 2026 Indikatoren-DRGs); PpUGV bleibt für Krankenhäuser verbindlich und durchsetzbar.",
  }),
});

/**
 * 8-Felder-Betreiberpaket-Eintrag (ohne Geheimnisse) für PB-35 Pflege/PeBeM.
 */
export const PEBEM_BETREIBERPAKET_OFFEN = Object.freeze([
  Object.freeze({
    id: "BP-PB35-PEBEM-01",
    bereich: "PB-35 Pflege & PeBeM (§ 113c SGB XI)",
    art: "Rechtsquellen- und Landesrahmenvertrag-Freigabe",
    status: "offen",
    verantwortlich: "Betreiber / Pflegedienstleitung / Fachanwalt Sozialrecht",
    benoetigteAngaben: "Gültiger Landesrahmenvertrag (§ 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI) je Bundesland inkl. Mindestpersonalausstattung und Fachkraft-Zielanteil, Pflegesatzvereinbarung (§ 84 Abs. 5 SGB XI), ggf. Ausfall-/Personalpool-Konzept (§ 113c Abs. 2 SGB XI), Einordnung nach PflFAssG ab 01.01.2027 sowie gesonderte § 43b-Vereinbarung (§ 84 Abs. 8 / § 85 Abs. 8 SGB XI).",
    grund: "Bundesrechtlich sind nur die VZÄ-Obergrenzen (§ 113c Abs. 1 SGB XI) einheitlich festgelegt; verbindliche Untergrenzen, Fachkraftquoten und Bestandsschutzregelungen sind landes- und einrichtungsspezifisch.",
    naechsterSchritt: "Einschlägigen LRV sowie PDF-Volltexte (GKV-SV Empfehlungen § 113c Abs. 4, BGBl. 2025 I Nr. 259/371) prüfen, als neue append-only PeBeM-Fassung anlegen und erst danach pruefstatus auf geprueft setzen.",
  }),
]);
