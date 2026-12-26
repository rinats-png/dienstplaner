/* ==========================================================================
   ZUGANG EINER PERSON (Personalakte, nur Organisationsleitung)

   Bisher erreichte die Leitung Einladungen, Zugangsstand und Sperren nur über die Maske am Fuß der Personalliste, mit einer Auswahl
   über alle Personen — von der Person aus (Akte öffnen) fehlte der Weg. Hier steht dieselbe Maske (Einladungen, `personId`) für genau
   diese Person: Zugangsstand aus der Zugangsliste, Einladung ausstellen, Code für den zweiten Faktor, offene Einladung widerrufen, den
   aus einer Einladung entstandenen Zugang sperren („zurückziehen"). Rechte, Bestätigung, zweite Leitung und Bremse prüft der Server
   (server/funktionen/einladung.mjs); nicht im Demozugang, nicht für Personen, die man nicht einladen darf.
   ========================================================================== */
import { darf } from "../lib/berechtigung.js";
import { heute } from "../lib/datum.js";
import * as SP from "../speicher.js";
import { Einladungen } from "../ansichten/einladungen.jsx";

export function PersonZugang({ sitz, p, api = SP }) {
  if (!sitz || !p || !darf(sitz, "roles.assign") || (SP.zugangsdaten() || {}).demo) return null;
  /* Wer schon ausgetreten ist, bekommt keinen neuen Zugang; ein künftiger Austritt hindert nichts. */
  if (p.anonym || (p.austritt && p.austritt < heute())) return null;
  return <Einladungen sitz={sitz} personId={p.id} api={api} />;
}
