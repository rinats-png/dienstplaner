/* ==========================================================================
   KI-DATENSCHUTZHINWEIS — gemeinsame, schreibgeschützte Quelle für die
   Vorab-Anzeige und Einwilligungsbindung in SelbstbuchungKarte sowie die
   Darstellung der Rechtstexte in der Anwendung.

   - Strikt browser-sicher (keine Node-Module, keine Umgebungszugriffe,
     keine Geheimnisse, keine erfundenen AVV-Abschlussdaten).
   - Bildet den verifizierten Stand für Google Gemini Developer API
     (Paid Services) gemäß Betreiberentscheidung vom 28.12.2026 ehrlich ab.
   ========================================================================== */

const tief = (wert) => {
  if (!wert || typeof wert !== "object") return wert;
  for (const eintrag of Object.values(wert)) {
    if (eintrag && typeof eintrag === "object") tief(eintrag);
  }
  return Object.freeze(wert);
};

export const KI_DATENSCHUTZ_HINWEIS_VERSION = "2026-12-28-gemini-v1";

export const KI_DATENSCHUTZ_HINWEIS = tief({
  version: KI_DATENSCHUTZ_HINWEIS_VERSION,
  provider: "Google Ireland Limited / Google LLC (Gemini Developer API, Paid Services)",
  devToolsSeparation:
    "Entwicklungswerkzeuge (Claude Code, Google Antigravity) sind strikt von der produktiven Kundendatenverarbeitung getrennt und kein Produktiv-KI-Anbieter der Anwendung.",
  processingLocation:
    "Internationale Verarbeitung außerhalb der EU (u. a. USA) möglich; es besteht keine ausschließliche EU-Datenresidenz-Zusage.",
  abuseMonitoringDays: 55,
  abuseMonitoringNote:
    "55 Tage Aufbewahrung ausschließlich zur dokumentierten Missbrauchs- und Richtlinienprüfung durch Google (durch Betreiberentscheidung vom 28.12.2026 akzeptiert).",
  optionalLogging: "ausgeschaltet (optionale Aufbewahrung 7 Tage)",
  zeroTraining: true,
  zdrClaim: false,
  euOnlyClaim: false,
  transferBasis:
    "Google Data Processing Addendum (business.safety.google/processorterms/), EU-US Data Privacy Framework (DPF) / EU-Standardvertragsklauseln (SCCs) sowie technische Schutzmaßnahmen (standardmäßige Pseudonymisierung, Eingabe-Positivliste und Leckprüfung).",
  pseudonymizationDefault: true,
  forbiddenData: ["Gesundheitsdaten", "Diagnosen", "Patientendaten", "Bankdaten"],
  humanOversight:
    "KI-Ausgaben sind unverbindliche Vorschläge und Hinweise ohne automatische Personalentscheidungen. Fachliche Prüfung und Bestätigung bleiben stets Aufgabe berechtigter Personen.",
  avvStatus:
    "Es wird kein unterzeichnetes AVV-Abschlussdatum unterstellt; vor produktiver Aktivierung mit Echtdaten sind die erforderlichen Vereinbarungen zu prüfen und abzuschließen.",
  links: {
    googleDpa: "https://business.safety.google/processorterms/",
    geminiTerms: "https://ai.google.dev/gemini-api/terms",
    geminiLogsPolicy: "https://ai.google.dev/gemini-api/docs/logs-policy",
    datenschutz: "/datenschutz.html#ki",
    sicherheitAv: "/sicherheit.html#av",
  },
  kurztext:
    "Optionale KI (CENTRIC Intelligence) nutzt die Google Gemini Developer API (Paid Services, Google Ireland Limited / Google LLC). " +
    "55 Tage Aufbewahrung ausschließlich zur Missbrauchs- und Richtlinienprüfung (Betreiberentscheidung 28.12.2026); " +
    "optionales API-Logging ist ausgeschaltet (optionale Aufbewahrung 7 Tage); kein Modelltraining; " +
    "keine Zero-Data-Retention- oder reine EU-Datenresidenz-Zusage (internationale Verarbeitung möglich). " +
    "Grundlage: Google DPA (business.safety.google/processorterms/), EU-US DPF / SCCs, standardmäßige Pseudonymisierung; " +
    "keine Gesundheits-, Diagnose-, Patienten- oder Bankdaten. Menschliche Prüfung bleibt Pflicht; kein unterzeichnetes AVV-Datum unterstellt.",
  zustimmungText:
    "Ich habe den KI-Datenschutzhinweis (Version 2026-12-28-gemini-v1) zur Kenntnis genommen: " +
    "Optionale Verarbeitung über Google Gemini Developer API (Paid Services, Google Ireland Limited / Google LLC) " +
    "mit 55 Tagen Missbrauchs- und Richtlinienprüfung, ausgeschaltetem optionalen API-Logging (optionale Aufbewahrung 7 Tage), " +
    "ohne Modelltraining, ohne Zero-Data-Retention- oder reine EU-Datenresidenz-Zusage (internationale Verarbeitung möglich), " +
    "standardmäßiger Pseudonymisierung und Ausschluss von Gesundheits-, Diagnose-, Patienten- und Bankdaten.",
  volltextPunkte: [
    "Anbieter (Produktivlaufzeit): Google Ireland Limited / Google LLC über die Gemini Developer API (Paid Services). Anthropic/Claude wird nicht als Produktiv-KI-Anbieter eingesetzt.",
    "Trennung der Entwicklungswerkzeuge: Claude Code (Anthropic) und Google Antigravity (Google) sind strikt von der produktiven Kundendatenverarbeitung getrennt.",
    "Verarbeitungsort: Internationale Verarbeitung außerhalb der EU (u. a. USA) ist möglich; keine ausschließliche EU-Datenresidenz-Zusage.",
    "Aufbewahrung und Missbrauchsprüfung: 55 Tage ausschließlich zur dokumentierten Missbrauchs- und Richtlinienprüfung durch Google (akzeptiert durch Betreiberentscheidung vom 28.12.2026).",
    "Optionales API-Logging: ausgeschaltet (optionale Aufbewahrung 7 Tage, sofern projektseitig aktiviert).",
    "Modelltraining und ZDR: Kein Modelltraining mit Eingaben oder Ausgaben unter Paid Services; keine Zero-Data-Retention-Zusage (keine 0-Tage-Löschzusage).",
    "Übermittlungsgrundlage: Google DPA (business.safety.google/processorterms/), EU-US Data Privacy Framework (DPF) / EU-Standardvertragsklauseln (SCCs) sowie technische Schutzmaßnahmen.",
    "Datensparsamkeit und Ausschlüsse: Standardmäßige Pseudonymisierung (keine Klarnamen im Standardpfad); Gesundheitsdaten, Diagnosen, Patientendaten und Bankdaten dürfen nicht übermittelt werden.",
    "Menschliche Aufsicht: KI-Ergebnisse sind unverbindliche Vorschläge ohne automatische Personalentscheidungen; Prüfung und Bestätigung erfolgen stets durch berechtigte Personen.",
    "AVV-Vorbehalt: Es wird kein unterzeichnetes Google-AVV-Abschlussdatum unterstellt; vor Einsatz mit Echtdaten sind die erforderlichen Vereinbarungen abzuschließen.",
  ],
});
