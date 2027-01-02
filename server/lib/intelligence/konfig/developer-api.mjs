/* ==========================================================================
   INTELLIGENCE — NETZFREIE BETREIBER-BEREITSCHAFT & DATENSCHUTZFAKTEN
   FÜR DIE REGULÄRE GEMINI DEVELOPER API (`gemini_generate`, SURGE-W112)

   Eigenschaften:
   - Strikt netzfrei (0 HTTP-Aufrufe, 0 externe SDKs).
   - Liest niemals Umgebungsvariablen selbst (erhält `env` als Argument) und zieht
     keine `gateway/`-Module in den Importgraphen (Strang-C-konform).
   - Gibt niemals Schlüssel, Projektkennungen, Alias-/MAC-Schlüssel oder
     Rohwerte aus `env` zurück.
   - Nutzt ausschließlich die zulässigen Prüfstatuswerte
     (`PASS`, `FAIL`, `WARNING`, `NOT_RUN`, `BLOCKED`, `NOT_APPLICABLE`).
   - Dokumentiert Verarbeitungsort und Aufbewahrungsfristen ehrlich
     (keine EU-Datenresidenz bei `gemini_generate`, 55 Tage
     Missbrauchsüberwachung, 55 Tage Standard-Entwicklerlogs sofern nicht in
     Google AI Studio abgeschaltet, kein Modelltraining bei Paid Services).
   ========================================================================== */

import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  endpunktAusEnv,
  geminiLaufzeitStatus,
} from "../transport/gemini-status.mjs";

const tief = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tief(v);
  return Object.freeze(o);
};

const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/**
 * Ehrliche, belegte Datenschutz- und Aufbewahrungsfakten der regulären
 * Google Gemini Developer API (Paid Services, Google AI Studio).
 * Quellen: ai.google.dev/gemini-api/terms, ai.google.dev/gemini-api/docs/logs-policy,
 * cloud.google.com/terms/data-processing-addendum (Stand 2026-12-26).
 */
export const GEMINI_DEV_API_DATENSCHUTZ = tief({
  endpunkt: "gemini_generate",
  euDatenresidenz: false,
  verarbeitungsort: "global (Google-Infrastruktur weltweit, inkl. USA; keine EU-Datenresidenz-Garantie; EU-Residenz erfordert Vertex AI europe-west3)",
  missbrauchsUeberwachungTage: 55,
  entwicklerLogsStandardTage: 55,
  zeroDataRetentionVerfuegbar: false,
  zdrClaim: false,
  trainingMitDatenBeiPaidServices: false,
  kostenloseStufeFuerEwrZulaessig: false,
  anwendungSendetStoreFalse: false,
  klarnamenZulaessig: true,
  gesundheitsdatenZulaessig: false,
  pseudonymisierungStandard: false,
  interactionsApiSpeicherungAus: true,
  namensModus: "klarnamen",
  namensPolitikVersion: "np-kn-1",
  voraussetzungen: [
    "Paid Services über verknüpftes Cloud-Billing-Konto aktiv (Free Tier für EWR/CH/UK-Endnutzeranwendungen unzulässig).",
    "API-Call-Logging (Logs and Datasets) im Google-AI-Studio-Projekt deaktiviert und keine Datensatz-Spende aktiviert.",
    "Google Cloud Data Processing Addendum (CDPA/AVV) angenommen und über CENTRIC_KI_AVV_DATUM hinterlegt.",
    "Klarnamen-ID-Pfad (np-kn-1) für funktionsnotwendige Betriebsdaten ohne vorgeschaltete Pseudonymisierung; Krankheits- und Gesundheitsdaten sowie Kontakt-/Zugangsdaten ausnahmslos fail-closed gesperrt; Interactions-API-Speicherung aus; explizite CENTRIC_GEMINI_GLOBAL_FREIGABE=ja.",
    "Drittlandtransfer-Grundlage (EU-US Data Privacy Framework / SCCs, TIA) und Datenschutzinformation für Betriebe dokumentiert.",
    "Projekt-Ausgabenobergrenze, deaktivierte automatische Aufladung, getrennte Entwicklungsreserve und 10-Minuten-Kostenfenster eingerichtet.",
    "Für strenge EU-Datenresidenz oder Zero Data Retention (ZDR): Wechsel auf Vertex AI (vertex_gemini, Region europe-west3).",
  ],
  quellen: {
    nutzungsbedingungen: "https://ai.google.dev/gemini-api/terms",
    protokollierung: "https://ai.google.dev/gemini-api/docs/logs-policy",
    auftragsverarbeitung: "https://cloud.google.com/terms/data-processing-addendum",
    vertexDatenresidenz: "https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency",
  },
});

const punkt = (id, status, hinweis) => Object.freeze({ id, status, hinweis });

/**
 * Netzfreie Betreiber-Bereitschaftsprüfung für die reguläre Gemini Developer API.
 * Öffnet keine Gates, führt keine Netzaufrufe aus und gibt keine Geheimnisse aus.
 * @param {Record<string, string | undefined>} [env]
 * @param {() => number} [jetzt]
 */
export function geminiDeveloperApiBereitschaft(env = {}, jetzt = Date.now) {
  const quelle = env && typeof env === "object" ? env : {};
  const e = endpunktAusEnv(quelle, jetzt);
  const status = geminiLaufzeitStatus(quelle, jetzt);
  const reserveRoh = eigen(quelle, GEMINI_ENV_NAMEN.entwicklungsReserveEuro);
  const reserveGesetzt = reserveRoh !== undefined && reserveRoh !== null && String(reserveRoh).trim() !== "";
  const gateOffen = status.bereit && (status.euDatenresidenz || status.globalPseudonymisiertFreigegeben);
  const bereit = gateOffen && e.protokoll === "gemini_generate";

  const pruefpunkte = [
    punkt(
      "PROTOKOLL_GEMINI_GENERATE",
      e.protokoll === "gemini_generate" ? "PASS" : "FAIL",
      e.protokoll === "gemini_generate"
        ? "Endpunktprotokoll gemini_generate konfiguriert."
        : "CENTRIC_GEMINI_ENDPUNKT ist nicht auf gemini_generate gesetzt.",
    ),
    punkt(
      "SCHLUESSEL_HINTERLEGT",
      e.schluesselOk ? "PASS" : "FAIL",
      e.schluesselOk
        ? "API-Schlüssel formal hinterlegt, aber offline nicht beim Anbieter authentifiziert (Wert wird nie ausgegeben)."
        : e.schluesselFormatFehler
          ? "API-Schlüssel vorgesehen, gesetzter Wert erfüllt Mindestanforderung nicht (Wert wird nie ausgegeben)."
          : "API-Schlüssel vorgesehen, noch nicht hinterlegt.",
    ),
    punkt(
      "SCHLUESSEL_AUTHENTIFIZIERT",
      "NOT_RUN",
      "Authentifizierungsnachweis beim Anbieter wurde offline nicht ausgeführt (hinterlegt ≠ authentifiziert; kein bezahlter Aufruf erfolgt).",
    ),
    punkt(
      "BASIS_URL_GUELTIG",
      e.urlOk ? "PASS" : "FAIL",
      e.urlOk
        ? "HTTPS-Basis-URL geprüft (SSRF-Sperre aktiv)."
        : "Basis-URL ungültig oder durch SSRF-Sperre abgelehnt.",
    ),
    punkt(
      "AVV_DATUM_GUELTIG",
      e.avvOk ? "PASS" : "FAIL",
      e.avvOk
        ? "CDPA-/AVV-Datum gültig hinterlegt."
        : "CENTRIC_KI_AVV_DATUM fehlt oder liegt in der Zukunft.",
    ),
    punkt(
      "GLOBAL_PSEUDONYM_FREIGABE",
      e.globalFreigabe ? "PASS" : "FAIL",
      e.globalFreigabe
        ? "Explizite Freigabe CENTRIC_GEMINI_GLOBAL_FREIGABE=ja aktiv (Klarnamen-ID-Pfad np-kn-1 ohne Gesundheitsdaten, 55 Tage Missbrauchsüberwachung, kein ZDR)."
        : "CENTRIC_GEMINI_GLOBAL_FREIGABE=ja fehlt (Gate bleibt fail-closed zu).",
    ),
    punkt(
      "KLARNAMEN_GESUNDHEITSSCHUTZ",
      status.gesundheitsdatenGesperrt === true && status.interactionsSpeicherungAus === true ? "PASS" : "FAIL",
      "Klarnamen-ID-Pfad (np-kn-1) ohne Pseudonymisierung; Krankheits- und Gesundheitsdaten ausnahmslos gesperrt; Interactions-API-Speicherung aus (55 Tage Missbrauchsüberwachung berücksichtigt).",
    ),
    punkt(
      "ANWENDUNG_STORE_FALSE",
      "NOT_APPLICABLE",
      "Die native Gemini-REST-API (:generateContent) lehnt das Feld store mit HTTP 400 ab; der Transport sendet kein store-Feld. Speicherung/Logging wird im Google-AI-Studio-Projekt gesteuert (siehe AI_STUDIO_LOGGING_AUS).",
    ),
    punkt(
      "PROFIL_QUALITAET",
      e.profil === "qualitaet" ? "PASS" : "WARNING",
      e.profil === "qualitaet"
        ? "Qualitätsprofil aktiv (Stufe 2: gemini-4-neon, Stufe 3: gemini-4-carbon)."
        : "Standardprofil aktiv; für anspruchsvolle Aufgaben wird CENTRIC_GEMINI_PROFIL=qualitaet empfohlen.",
    ),
    punkt(
      "PROJEKT_OBERGRENZE",
      e.projektObergrenzeEuro !== null && e.projektObergrenzeEuro > 0 && !e.budgetFehler ? "PASS" : "FAIL",
      e.projektObergrenzeEuro !== null && !e.budgetFehler
        ? "Projekt-Ausgabenobergrenze gesetzt und mit 10-Minuten-Marge verrechnet."
        : "CENTRIC_KI_PROJEKT_OBERGRENZE_EURO fehlt oder ist ungültig.",
    ),
    punkt(
      "ENTWICKLUNGSRESERVE",
      reserveGesetzt && e.verfuegbaresGuthabenEuro !== null && !e.budgetFehler ? "PASS" : "FAIL",
      reserveGesetzt && e.verfuegbaresGuthabenEuro !== null && !e.budgetFehler
        ? "Verfügbares Guthaben und Entwicklungsreserve getrennt ausgewiesen (keine Doppelverplanung)."
        : "CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO oder CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO fehlt.",
    ),
    punkt(
      "PRODUKTIV_BUDGET",
      !e.budgetFehler && e.effektivesMonatsBudgetEuro > 0 && e.effektivesTagesBudgetEuro > 0 && e.fensterBudgetEuro > 0 ? "PASS" : "FAIL",
      !e.budgetFehler && e.effektivesMonatsBudgetEuro > 0
        ? "Effektives Monats-, Tages- und 10-Minuten-Budget positiv und gedeckelt."
        : "Effektives Produktivbudget erschöpft oder fehlerhaft (fail-closed).",
    ),
    punkt(
      "LIVE_SCHALTER",
      e.liveAktiv ? "PASS" : "BLOCKED",
      e.liveAktiv
        ? "CENTRIC_KI_ANBIETER_LIVE=ja gesetzt."
        : "CENTRIC_KI_ANBIETER_LIVE nicht auf ja gesetzt (Gate bewusst geschlossen).",
    ),
    punkt(
      "AI_STUDIO_LOGGING_AUS",
      "NOT_RUN",
      "Externe Einstellung in Google AI Studio (Logs and Datasets aus, keine Datensatz-Spende) manuell durch Betreiber prüfen.",
    ),
    punkt(
      "LIVE_TEST_SYNTHETISCH",
      "NOT_RUN",
      "Netzfreie Prüfung ohne externen API-Aufruf; synthetischer Live-Test erst nach Betreiberfreigabe.",
    ),
  ];

  const funktionen19 = Object.freeze(
    GEMINI_FUNKTIONS_KATALOG_19.map((f) => Object.freeze({
      ...f,
      modell: status.modelle[`stufe${f.stufe}`] || f.modell,
    })),
  );

  return Object.freeze({
    schema: "centric-w112-gemini-developer-api/v1",
    bereit,
    gateOffen,
    schluesselStatus: status.schluesselStatus,
    schluesselFormatFehler: status.schluesselFormatFehler,
    authentifiziert: status.authentifiziert,
    authentifizierungStatus: status.authentifizierungStatus,
    protokoll: status.protokoll,
    profil: status.profil,
    datenschutzModus: status.datenschutzModus,
    modelle: status.modelle,
    eskalationsModell: status.modelle.stufe3,
    budget: status.budgetSchutz,
    datenschutz: GEMINI_DEV_API_DATENSCHUTZ,
    funktionen19,
    pruefpunkte: Object.freeze(pruefpunkte),
  });
}
