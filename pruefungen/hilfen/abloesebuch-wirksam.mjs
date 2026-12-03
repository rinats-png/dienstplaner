/* ==========================================================================
   Prüfhilfe: Ablösebuch WIRKSAM wie im Betrieb (Z10-Voraussetzung, W27).

   Der Verlustweg (Z10, CENTRIC_KONTOWIEDERHERSTELLUNG=1) öffnet nur zusammen mit einem wirksamen Ablösebuch
   (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar). Diese Hilfe stellt genau das in einer Prüfung her:
     - CENTRIC_ABLOESEBUCH=true
     - Ablösebuch gebunden (in NODE_ENV=test nur auf Wunsch: abloesebuchQuelle(VORGABE))
     - CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS mit einer Kopie des Konto-Widerrufbuchs daneben
       (`widerrufbuch-letzte/`, wie sie der Sicherungsjob ablegt) — sonst antwortet das Buch 503.
   Keine Geheimnisse; alle Pfade im Temp-Verzeichnis der Prüfung.
   ========================================================================== */

import { mkdir, copyFile, rm } from "node:fs/promises";
import path from "node:path";

/**
 * @param {{laden: () => any, wurzel: string}} a  `wurzel`: Temp-Verzeichnis der Prüfung (Status liegt daneben)
 * @returns {Promise<{status: string, aufraeumen: () => Promise<void>}>}
 */
export async function abloesebuchWirksam({ laden, wurzel }) {
  const ZF = await import("../../server/lib/zweifaktor.mjs");
  const KB = await import("../../server/lib/kontowiderrufbuch.mjs");
  const WS = await import("../../server/lib/widerrufbuchsicherung.mjs");
  const { zustandsVerzeichnis } = await import("../../server/lib/schluesselepoche.mjs");
  const status = `${wurzel}-abloese-status`;
  await mkdir(path.join(status, WS.LETZTE_KOPIE), { recursive: true });
  process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = path.join(status, "widerrufbuch-status.json");
  ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE);
  await KB.kontobuchGeprueft(laden());
  await copyFile(path.join(zustandsVerzeichnis(), KB.KONTOBUCH_DATEI), path.join(status, WS.LETZTE_KOPIE, KB.KONTOBUCH_DATEI));
  process.env.CENTRIC_ABLOESEBUCH = "true";
  KB.zustandRuecksprungSetzen(0, { ms: 0 });
  return {
    status,
    aufraeumen: async () => {
      delete process.env.CENTRIC_ABLOESEBUCH;
      delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
      ZF.abloesebuchQuelle(undefined);
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      await rm(status, { recursive: true, force: true });
    },
  };
}
