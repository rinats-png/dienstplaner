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
  provider: "Google Cloud EMEA Limited (DE-Ländertabelle) / Google LLC (Gemini Developer API, Paid Services)",
  devToolsSeparation:
    "Entwicklungswerkzeuge (Claude Code, Google Antigravity) sind strikt von der produktiven Kundendatenverarbeitung getrennt und kein Produktiv-KI-Anbieter der Anwendung.",
  processingLocation:
    "Internationale Verarbeitung außerhalb der EU (u. a. USA) möglich; es besteht keine ausschließliche EU-Datenresidenz-Zusage.",
  abuseMonitoringDays: 55,
  abuseMonitoringNote:
    "55 Tage Aufbewahrung ausschließlich zur dokumentierten Missbrauchs- und Richtlinienprüfung durch Google (durch Betreiberentscheidung vom 28.12.2026 akzeptiert).",
  optionalLogging: "ausgeschaltet (bei Aktivierung 7/14/28/55 Tage wählbar)",
  zeroTraining: true,
  zdrClaim: false,
  euOnlyClaim: false,
  transferBasis:
    "Gemini-Zusatzbedingungen (23.03.2026), Google Processor DPA v10 (07.05.2026, business.safety.google/processorterms/) und Diensteliste (27.04.2026, business.safety.google/services/; Paid Tier 1, Ländertabelle DE: Google Cloud EMEA Limited); Anlage 3A § 7: DPF für zertifizierte US-Empfänger / SCCs soweit einschlägig. Offene DPA-§-11-Lücke: Die verlinkte Liste (12.12.2025, business.safety.google/subprocessors/) enthält noch keine dienstspezifische Zuordnung für Gemini Developer API (keine Vertex-/Cloud-Liste unterstellt); technische Schutzmaßnahmen (Klarnamen nur bei erfüllten Schutzbedingungen, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus [nur generateContent, kein store], Eingabe-Positivliste und Leckprüfung).",
  pseudonymizationDefault: false,
  forbiddenData: ["Gesundheitsdaten", "Diagnosen", "Patientendaten", "Bankdaten"],
  humanOversight:
    "KI-Ausgaben sind unverbindliche Vorschläge und Hinweise ohne automatische Personalentscheidungen. Fachliche Prüfung und Bestätigung bleiben stets Aufgabe berechtigter Personen.",
  avvStatus:
    "Es wird kein unterzeichnetes AVV-Abschlussdatum und kein Rechnungsbeleg unterstellt (Paid Tier 1 eingerichtet, optionales Projektlogging am 30.12.2026 als AUS bestätigt); die DPA-§-11-Unterauftragnehmerliste für Gemini Developer API sowie die konkrete Transferbelegung bleiben vor Einsatz mit echten Kundendaten offen.",
  links: {
    googleDpa: "https://business.safety.google/processorterms/",
    googleServices: "https://business.safety.google/services/",
    googleSubprocessors: "https://business.safety.google/subprocessors/",
    geminiTerms: "https://ai.google.dev/gemini-api/terms",
    geminiLogsPolicy: "https://ai.google.dev/gemini-api/docs/logs-policy",
    datenschutz: "/datenschutz.html#ki",
    sicherheitAv: "/sicherheit.html#av",
  },
  kurztext:
    "Optionale KI (CENTRIC Intelligence) nutzt die Google Gemini Developer API (Paid Tier 1, Ländertabelle DE: Google Cloud EMEA Limited / Google LLC). " +
    "55 Tage Aufbewahrung im Regelfall zur Missbrauchs- und Richtlinienprüfung (mögliche menschliche Prüfung); " +
    "optionales Projektlogging ist ausgeschaltet (bei Aktivierung 7/14/28/55 Tage wählbar); kein Modelltraining auf Paid Services; " +
    "keine Zero-Data-Retention- oder reine EU-Datenresidenz-Zusage (internationale Verarbeitung möglich). " +
    "Grundlage: Processor DPA v10 (07.05.2026), Diensteliste (27.04.2026), Anlage 3A § 7 (DPF/SCCs), Klarnamen nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus [nur generateContent, kein store]); " +
    "keine Gesundheits-, Diagnose-, Patienten- oder Bankdaten. Offene DPA-§-11-Lücke: Liste vom 12.12.2025 ohne dienstspezifische Gemini-Developer-API-Zuordnung; " +
    "kein unterzeichnetes AVV-Annahmedatum unterstellt.",
  zustimmungText:
    "Ich habe den KI-Datenschutzhinweis (Version 2026-12-28-gemini-v1) zur Kenntnis genommen: " +
    "Optionale Verarbeitung über Google Gemini Developer API (Paid Services, Google Cloud EMEA Limited [DE-Ländertabelle] / Google LLC) " +
    "mit 55 Tagen Missbrauchs- und Richtlinienprüfung, ausgeschaltetem optionalen API-Logging (bei Aktivierung 7/14/28/55 Tage wählbar), " +
    "ohne Modelltraining, ohne Zero-Data-Retention- oder reine EU-Datenresidenz-Zusage (internationale Verarbeitung möglich), " +
    "Klarnamen-Übermittlung nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus) und ausnahmslosem Ausschluss von Gesundheits-, Diagnose-, Patienten- und Bankdaten.",
  volltextPunkte: [
    "Anbieter (Produktivlaufzeit): Google Cloud EMEA Limited (DE-Ländertabelle) / Google LLC über die Gemini Developer API (Paid Services). Anthropic/Claude wird nicht als Produktiv-KI-Anbieter eingesetzt.",
    "Trennung der Entwicklungswerkzeuge: Claude Code (Anthropic) und Google Antigravity (Google) sind strikt von der produktiven Kundendatenverarbeitung getrennt.",
    "Verarbeitungsort: Internationale Verarbeitung außerhalb der EU (u. a. USA) ist möglich; keine ausschließliche EU-Datenresidenz-Zusage.",
    "Aufbewahrung und Missbrauchsprüfung: 55 Tage ausschließlich zur dokumentierten Missbrauchs- und Richtlinienprüfung durch Google (akzeptiert durch Betreiberentscheidung vom 28.12.2026).",
    "Optionales API-Logging: ausgeschaltet (am 30.12.2026 für das Geschäftskonto bestätigt; bei Aktivierung stehen 7, 14, 28 oder 55 Tage zur Wahl).",
    "Modelltraining und ZDR: Kein Modelltraining mit Eingaben oder Ausgaben unter Paid Services (Nutzungs-/Abrechnungsmetadaten gesondert geregelt); keine Zero-Data-Retention-Zusage (keine 0-Tage-Löschzusage).",
    "Übermittlungsgrundlage: Gemini-Zusatzbedingungen (23.03.2026), Processor DPA v10 (07.05.2026), Diensteliste (27.04.2026, Paid Tier 1, DE-Ländertabelle: Google Cloud EMEA Limited), Anlage 3A § 7 (DPF für zertifizierte US-Empfänger / SCCs soweit einschlägig) sowie technische Schutzmaßnahmen.",
    "Unterauftragsverarbeitung (DPA § 11): Die verlinkte öffentliche Liste vom 12.12.2025 (business.safety.google/subprocessors/) nennt Workspace/Voice und RCS und liefert derzeit keine dienstspezifische Zuordnung für Gemini Developer API; eine Vertex-/Cloud-Liste wird nicht unterstellt. Konkrete Empfänger, Länder und Fernzugriffe bleiben offen.",
    "Datensparsamkeit und Ausschlüsse: Übermittlung mit Klarnamen nur bei erfüllten Schutzbedingungen (kein Modelltraining, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus [nur generateContent, kein store]); Gesundheitsdaten, Diagnosen, Patientendaten und Bankdaten sind ausnahmslos ausgeschlossen.",
    "Menschliche Aufsicht: KI-Ergebnisse sind unverbindliche Vorschläge ohne automatische Personalentscheidungen; Prüfung und Bestätigung erfolgen stets durch berechtigte Personen.",
    "AVV-Vorbehalt: Rechnungsbeleg und ursprüngliches Annahmedatum wurden nicht eingesehen; es wird kein unterzeichnetes Google-AVV-Abschlussdatum unterstellt.",
  ],
});
