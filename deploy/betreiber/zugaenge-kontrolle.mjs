/* Kontrolle nach der Zugangserneuerung (E-8) – nur lesend, ohne Geheimnisse, nur Zahlen.
   Zählt über ALLE Räume (das Skript zugaenge-erneuern.py sieht nur den Raum des Betreibercodes).

   Auf dem VPS (Programm über die Standardeingabe, der Container bleibt unverändert und schreibgeschützt):
     cd /opt/apps/centric-dienstplanung
     docker compose exec -T centric-dp-web node --input-type=module < ~/zugaenge-kontrolle.mjs

   Soll nach E-8: „Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1;
   Ursprungsschlüssel nicht gesetzt“. Demozugänge zählen nicht (sie sind kein Betreiberzugang).
   W55: Zweite Zeile mit dem Ablauf des Verwalterzugangs (längster aktiver Schlüssel, verwalterAblaufLage), ab 21 Tagen
   vor Ablauf mit „ERNEUERUNG FÄLLIG“. Neue Verwalterschlüssel gelten 90 Tage, ältere behalten ihr Datum. */
import { getStore } from "./server/lib/ablage.mjs";
import { alleKonten } from "./server/lib/konten.mjs";
import { verwalterListe, verwalterAblaufLage, VERWALTER_HINWEIS_TAGE } from "./server/lib/verwalter.mjs";
import { zweifaktorStand } from "./server/lib/zweifaktor.mjs";
import { betreiberZweifaktorId } from "./server/lib/betreiber-zweifaktor.mjs";

const s = getStore({ name: "centric", consistency: "strong" });
const alle = await verwalterListe(s);
const v = alle.filter((x) => !x.gesperrt && !x.abgelaufen);
const b = Object.entries(await alleKonten(s)).filter(([, x]) => x && x.rolle === "betreiber" && !x.gesperrt && !x.demo);
let bf = 0;
for (const [h] of b) if ((await zweifaktorStand(s, betreiberZweifaktorId(h))).aktiv) bf++;
console.log(`Verwalter aktiv ${v.length}, mit Faktor ${v.filter((x) => x.zweifaktor).length}; `
  + `Betreibercodes aktiv ${b.length} (alle Räume), mit Faktor ${bf}; `
  + `Ursprungsschlüssel ${(process.env.CENTRIC_ADMIN || "").trim() ? "GESETZT" : "nicht gesetzt"}`);
const a = verwalterAblaufLage(alle);
console.log(!a.aktiv ? "Verwalterschlüssel: keiner aktiv"
  : !a.laeuftAb ? "Verwalterschlüssel unbefristet (vor W55 ausgestellt)"
    : `Verwalterschlüssel gültig bis ${a.laeuftAb.slice(0, 10)} (noch ${a.tageBisAblauf} Tage)`
      + (a.stufe === "warnung" ? ` — ERNEUERUNG FÄLLIG (Hinweis ab ${VERWALTER_HINWEIS_TAGE} Tagen vor Ablauf)` : ""));
