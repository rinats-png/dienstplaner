/* Laufzeit des Testbetriebs in Tagen — die eine Quelle (P-6 des Betreibers, Koordinator 03.12.2026).
   Der Server setzt sie durch (provisionierung.mjs: laeuftAb, aufraeumen.mjs: Löschlauf), die Preisquelle
   (preise.mjs testbetrieb.tage) und die Oberfläche (Selbststart, Einstieg, Mandantenanlage) lesen sie von hier.
   Rein und ohne Abhängigkeiten, damit auch die Oberfläche sie importieren kann. */
export const TESTTAGE = 30;
