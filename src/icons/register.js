/* ==========================================================================
   ICON_REGISTER — Verbindliche semantische Icon-Zuordnung (Crystal 1.5)

   Quelle: @tabler/icons-react (MIT, exakt gepinnt, Outline, Stroke 1.6–1.8).
   Jedes Symbol ist genau einem kanonischen Tabler-Namen, einer Kategorie und
   einer Standardgröße zugeordnet. Aliase sichern die bestehende App-API.
   ========================================================================== */

/** Verbindliche Hauptnavigations-Zuordnung (§ 5 Crystal Icon System). */
export const HAUPTNAV_ICONS = Object.freeze({
  heute: "layout-dashboard",
  planung: "calendar-week",
  anliegen: "checks",
  team: "users",
  auswertung: "clipboard-check",
  verwaltung: "settings",
  abmelden: "logout",
  betreiber: "settings",
});

/** Vollständiges semantisches Icon-Register (Kategorie, Tabler-Name, Größe, Strichstärke). */
export const ICON_REGISTER = Object.freeze({
  // Hauptnavigation (§ 5)
  "layout-dashboard": { tabler: "layout-dashboard", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Heute / Übersicht" },
  "calendar-week": { tabler: "calendar-week", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Planen / Wochen- und Monatsplan" },
  "checks": { tabler: "checks", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Entscheiden / Genehmigungen" },
  "users": { tabler: "users", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Team / Personal" },
  "clipboard-check": { tabler: "clipboard-check", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Prüfung / Kontrolle" },
  "settings": { tabler: "settings", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Verwaltung / Einstellungen" },
  "logout": { tabler: "logout", kategorie: "hauptnav", groesse: 22, strich: 1.7, zweck: "Abmelden" },

  // Bestehende CENTRIC-Icon-Namen (Abwärtskompatibilität src/gestalt/icons.jsx)
  "raster": { tabler: "layout-grid", kategorie: "layout", groesse: 18, strich: 1.7, zweck: "Kachelraster / Module" },
  "kalender": { tabler: "calendar", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Kalender / Jahresansicht" },
  "pruefliste": { tabler: "clipboard-list", kategorie: "pruefung", groesse: 18, strich: 1.7, zweck: "Prüfliste / Anträge" },
  "personen": { tabler: "users", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Personen / Team" },
  "saeulen": { tabler: "chart-bar", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Auswertung / Kennzahlen" },
  "zahnrad": { tabler: "settings", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Einstellungen / Betrieb" },
  "suche": { tabler: "search", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Suchen" },
  "plus": { tabler: "plus", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Hinzufügen / Neu" },
  "haken": { tabler: "check", kategorie: "status", groesse: 18, strich: 1.8, zweck: "Bestätigt / OK" },
  "kreis-haken": { tabler: "circle-check", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Abgeschlossen / Zulässig" },
  "kreis-leer": { tabler: "circle", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Leer / Offen" },
  "pfeil-rechts": { tabler: "arrow-right", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Weiter / Öffnen" },
  "chevron-links": { tabler: "chevron-left", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Zurück / Einklappen" },
  "chevron-rechts": { tabler: "chevron-right", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Vor / Aufklappen" },
  "chevron-unten": { tabler: "chevron-down", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Dropdown öffnen" },
  "chevron-oben": { tabler: "chevron-up", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Dropdown schließen" },
  "mehr": { tabler: "dots", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Weitere Aktionen" },
  "warnung": { tabler: "alert-triangle", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Warnung / Konflikt" },
  "info": { tabler: "info-circle", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Information / Hinweis" },
  "schloss": { tabler: "lock", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Datenschutz / Sperre" },
  "laden": { tabler: "loader-2", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Laden / Verarbeitung" },
  "export": { tabler: "download", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Herunterladen / Export" },
  "stift": { tabler: "pencil", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Bearbeiten" },
  "tausch": { tabler: "arrows-exchange", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Schichttausch / Börse" },
  "glocke": { tabler: "bell", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Mitteilungen / Bereitschaft" },
  "sonne": { tabler: "sun", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Helles Thema" },
  "mond": { tabler: "moon", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Dunkles Thema" },
  "heute": { tabler: "calendar-event", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Monatsplan / Heute-Termin" },
  "brief": { tabler: "mail", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Postfach / Übergabe" },
  "abmelden": { tabler: "logout", kategorie: "hauptnav", groesse: 20, strich: 1.7, zweck: "Abmelden" },
  "menue": { tabler: "menu-2", kategorie: "aktion", groesse: 20, strich: 1.7, zweck: "Navigationsmenü" },
  "filter": { tabler: "filter", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Filtern" },
  "uhr": { tabler: "clock", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Zeiten / Zeitachse" },
  "person": { tabler: "user", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Einzelperson / Profil" },
  "griff": { tabler: "grip-vertical", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Ziehgriff" },
  "notruf": { tabler: "bell-ringing", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Notruf / Ausfallmeldung" },
  "fahrzeug": { tabler: "car", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Betriebsmittel / Fahrzeug" },
  "schluessel": { tabler: "key", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Zugang / Kompetenz" },
  "buch": { tabler: "book", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Handbuch / Wachbuch" },
  "rettungsring": { tabler: "lifebuoy", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Hilfe / Belastbarkeit" },
  "schild": { tabler: "shield-check", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Qualifikation / Sicherheit" },
  "nadel": { tabler: "map-pin", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Standort / Einsatzort" },
  "stern": { tabler: "star", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Sondereinsatz / Hervorhebung" },
  "x": { tabler: "x", kategorie: "aktion", groesse: 18, strich: 1.8, zweck: "Schließen / Abbrechen" },
  "rueckgaengig": { tabler: "arrow-back-up", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Rückgängig" },
  "wiederholen": { tabler: "arrow-forward-up", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Wiederholen" },
  "euro": { tabler: "currency-euro", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Abrechnung / Rechnungen" },
  "rechner": { tabler: "calculator", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Preisrechner" },
  "tarif": { tabler: "diamond", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Tarif / Rabatte" },
  "krank": { tabler: "medical-cross", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Krankmeldung / Belastung" },
  "haus": { tabler: "home", kategorie: "navigation", groesse: 20, strich: 1.7, zweck: "Start / Telefon Heute" },
  "regler": { tabler: "adjustments-horizontal", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Ansicht / Einstellungen" },
  "offline": { tabler: "wifi-off", kategorie: "status", groesse: 18, strich: 1.7, zweck: "Offline-Hinweis" },

  // Erweiterte semantische Zuordnungen (§ 6 Crystal Icon System)
  "user-plus": { tabler: "user-plus", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Person hinzufügen" },
  "users-group": { tabler: "users-group", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Einheit / Teamgruppe" },
  "building": { tabler: "building", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Betrieb / Mandant" },
  "briefcase": { tabler: "briefcase", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Funktion / Rolle" },
  "certificate": { tabler: "certificate", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Qualifikation / Nachweis" },
  "file-check": { tabler: "file-check", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Nachweis geprüft" },
  "id-badge-2": { tabler: "id-badge-2", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Ausweis / Personalnummer" },
  "calendar-time": { tabler: "calendar-time", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Schichtzeit / Zeitfenster" },
  "clock-check": { tabler: "clock-check", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Zeit bestätigt" },
  "repeat": { tabler: "repeat", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Schichtfolge / Turnus" },
  "beach": { tabler: "beach", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Urlaub" },
  "first-aid-kit": { tabler: "first-aid-kit", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Krank / Ausfall" },
  "phone-call": { tabler: "phone-call", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Bereitschaft / Ruf" },
  "list-check": { tabler: "list-check", kategorie: "planung", groesse: 18, strich: 1.7, zweck: "Offene Aufgaben" },
  "report-analytics": { tabler: "report-analytics", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Bericht / Analyse" },
  "receipt": { tabler: "receipt", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Rechnung" },
  "coin-euro": { tabler: "coin-euro", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Betrag / Vergütung" },
  "scale": { tabler: "scale", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Recht / Arbeitszeitregel" },
  "activity": { tabler: "activity", kategorie: "auswertung", groesse: 18, strich: 1.7, zweck: "Auslastung / Lage" },
  "checklist": { tabler: "checklist", kategorie: "pruefung", groesse: 18, strich: 1.7, zweck: "Prüfauftrag" },
  "arrow-left": { tabler: "arrow-left", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Zurück" },
  "refresh": { tabler: "refresh", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Aktualisieren" },
  "upload": { tabler: "upload", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Importieren / Hochladen" },
  "file-export": { tabler: "file-export", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Exportieren" },
  "edit": { tabler: "edit", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Ändern" },
  "trash": { tabler: "trash", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Löschen" },
  "copy": { tabler: "copy", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Kopieren" },
  "eye": { tabler: "eye", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Anzeigen" },
  "eye-off": { tabler: "eye-off", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Ausblenden" },
  "external-link": { tabler: "external-link", kategorie: "aktion", groesse: 18, strich: 1.7, zweck: "Externer Verweis" },
  "help-circle": { tabler: "help-circle", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Hilfe" },
  "history": { tabler: "history", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Verlauf / Historie" },
  "layout-list": { tabler: "layout-list", kategorie: "layout", groesse: 18, strich: 1.7, zweck: "Listenansicht" },
  "layout-cards": { tabler: "layout-cards", kategorie: "layout", groesse: 18, strich: 1.7, zweck: "Kartenansicht" },
  "layout-sidebar-left-collapse": { tabler: "layout-sidebar-left-collapse", kategorie: "layout", groesse: 20, strich: 1.7, zweck: "Seitenleiste einklappen" },
  "layout-sidebar-left-expand": { tabler: "layout-sidebar-left-expand", kategorie: "layout", groesse: 20, strich: 1.7, zweck: "Seitenleiste ausklappen" },
  "sparkles": { tabler: "sparkles", kategorie: "intelligence", groesse: 18, strich: 1.7, zweck: "CENTRIC Intelligence" },
  "message": { tabler: "message", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Nachricht / Rückmeldung" },
  "notes": { tabler: "notes", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Notiz / Protokoll" },
  "shield-cog": { tabler: "shield-cog", kategorie: "system", groesse: 20, strich: 1.7, zweck: "Betreiber / Governance" },
  "shield-lock": { tabler: "shield-lock", kategorie: "system", groesse: 18, strich: 1.7, zweck: "2FA / Schutz" },
  "user-check": { tabler: "user-check", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Bestätigte Person" },
  "user-shield": { tabler: "user-shield", kategorie: "personal", groesse: 18, strich: 1.7, zweck: "Rolle / Berechtigung" },
  "contrast": { tabler: "contrast", kategorie: "system", groesse: 18, strich: 1.7, zweck: "Darstellung: wie System" },
});

/** Rückwärtskompatible Aliase (Master-Prompt + Kurzformen). */
export const ICON_ALIAS = Object.freeze({
  "chevron-l": "chevron-links",
  "chevron-r": "chevron-rechts",
  "chevron-u": "chevron-unten",
  "chevron-o": "chevron-oben",
  "kreuz": "x",
  "zurueck": "rueckgaengig",
});

/** Löst einen beliebigen Icon- oder Alias-Namen auf den kanonischen Tabler-Namen auf. */
export function tablerNameAufloesen(name) {
  if (!name || typeof name !== "string") return null;
  const ziel = ICON_ALIAS[name] || name;
  const eintrag = ICON_REGISTER[ziel];
  if (eintrag) return eintrag.tabler;
  return null;
}
