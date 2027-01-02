/* ==========================================================================
   Prüfhilfe: Ablösebuch WIRKSAM wie im Betrieb (Z10-Voraussetzung, W27).

   Der Verlustweg (Z10, CENTRIC_KONTOWIEDERHERSTELLUNG=1) öffnet nur zusammen mit einem wirksamen Ablösebuch
   (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar). Diese Hilfe stellt genau das in einer Prüfung her:
     - CENTRIC_ABLOESEBUCH=true
     - Ablösebuch gebunden (in NODE_ENV=test nur auf Wunsch: abloesebuchQuelle(VORGABE))
     - CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS mit einer Kopie des Konto-Widerrufbuchs daneben
       (`widerrufbuch-letzte/`, wie sie der Sicherungsjob ablegt) — sonst antwortet das Buch 503.
     - W51: Sicherungsnachweis wie im Betrieb — Statusdatei des Jobs (ergebnis ok, jetzt) und Status der Probe
       (widerrufbuch-probe-status.json, ergebnis ok); ohne beide ist Z10 geschlossen (z10-sicherungsnachweis.test.js).
   Keine Geheimnisse; alle Pfade im Temp-Verzeichnis der Prüfung.
   ========================================================================== */

import { mkdir, copyFile, rm, writeFile, readFile } from "node:fs/promises";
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
  const jetzt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  await writeFile(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS, JSON.stringify({ art: "widerrufbuch", zeit: jetzt,
    ergebnis: "ok", schritt: "fertig", code: 0, host: "centric", letzte_erfolgreiche: jetzt, snapshot_id: "a".repeat(64),
    snapshots: 1, buecher: 2, eintraege_codes: 0, eintraege_konten: 0, fehlend: 0, nachweis: "check+liste+rueckholung+siegel",
    dauer_s: 1, bild: "sha256:pruefung", repo: "0123456789abcdef", getrennt: "repo+passwort" }));
  await writeFile(path.join(status, WS.PROBE_STATUS_DATEI), JSON.stringify({ art: "widerrufbuch-probe", zeit: jetzt,
    ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 1, neuester: "a".repeat(64), vergleich: "", live_fehlend: 0,
    gegenprobe: "erkannt", gegenprobe_fehlend: 1, pruefsummen: "", dauer_s: 1, bild: "sha256:pruefung", repo: "0123456789abcdef",
    getrennt: "repo+passwort", check: "read-data" }));
  /* Der Job läuft im Betrieb stündlich, die Probe monatlich: Prüfungen mit gedrehter Uhr (Stunden, Tage) lesen die
     Dateien unverändert, nur ein bestandener Lauf gilt als „eben gelaufen“. Fehlt eine Datei oder ist sie gescheitert
     oder widersprüchlich, bleibt sie es. */
  WS.nachweisLeser(async (p) => {
    let j;
    try { j = JSON.parse(await readFile(p, "utf8")); } catch { return null; }
    if (j && j.ergebnis === "ok") {
      const jetzt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      if (j.art === "widerrufbuch" && j.letzte_erfolgreiche === j.zeit) j.letzte_erfolgreiche = jetzt;
      j.zeit = jetzt;
    }
    return j;
  });
  process.env.CENTRIC_ABLOESEBUCH = "true";
  KB.zustandRuecksprungSetzen(0, { ms: 0 });
  return {
    status,
    aufraeumen: async () => {
      delete process.env.CENTRIC_ABLOESEBUCH;
      delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
      ZF.abloesebuchQuelle(undefined);
      WS.nachweisLeser(undefined);
      KB.zustandRuecksprungSetzen(0, { ms: 0 });
      await rm(status, { recursive: true, force: true });
    },
  };
}
