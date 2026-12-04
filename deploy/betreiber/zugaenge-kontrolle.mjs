/* Kontrolle nach der Zugangserneuerung (E-8) – nur lesend, ohne Geheimnisse, nur Zahlen.
   Zählt über ALLE Räume (das Skript zugaenge-erneuern.py sieht nur den Raum des Betreibercodes).

   Auf dem VPS (Programm über die Standardeingabe, der Container bleibt unverändert und schreibgeschützt):
     cd /opt/apps/centric-dienstplanung
     docker compose exec -T centric-dp-web node --input-type=module < ~/zugaenge-kontrolle.mjs

   Soll nach E-8: „Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1;
   Ursprungsschlüssel nicht gesetzt“. Demozugänge zählen nicht (sie sind kein Betreiberzugang). */
import { getStore } from "./server/lib/ablage.mjs";
import { alleKonten } from "./server/lib/konten.mjs";
import { verwalterListe } from "./server/lib/verwalter.mjs";
import { zweifaktorStand } from "./server/lib/zweifaktor.mjs";
import { betreiberZweifaktorId } from "./server/lib/betreiber-zweifaktor.mjs";

const s = getStore({ name: "centric", consistency: "strong" });
const v = (await verwalterListe(s)).filter((x) => !x.gesperrt && !x.abgelaufen);
const b = Object.entries(await alleKonten(s)).filter(([, x]) => x && x.rolle === "betreiber" && !x.gesperrt && !x.demo);
let bf = 0;
for (const [h] of b) if ((await zweifaktorStand(s, betreiberZweifaktorId(h))).aktiv) bf++;
console.log(`Verwalter aktiv ${v.length}, mit Faktor ${v.filter((x) => x.zweifaktor).length}; `
  + `Betreibercodes aktiv ${b.length} (alle Räume), mit Faktor ${bf}; `
  + `Ursprungsschlüssel ${(process.env.CENTRIC_ADMIN || "").trim() ? "GESETZT" : "nicht gesetzt"}`);
