/* ==========================================================================
   ZUSTELLSTATUS IM POSTFACH — was ist aus Mail und Gerätemitteilung geworden?

   Der Server führt je eigener Mitteilung und Kanal einen Stand (GET /zustellung/status, server/lib/versand.mjs,
   anzeigeStatus): zugestellt, zurückgestellt (neuer Versuch folgt), fehlgeschlagen, übersprungen (mit festem Grund) oder
   läuft. Hier wird er in Sätze für die Person gefasst. Ohne Inhalt, ohne Adresse — der Server liefert beides nicht.
   Rein: keine Uhr, kein Netz.
   ========================================================================== */

const KANAL = { mail: "E-Mail", push: "Gerät" };

/** Gründe, aus denen ein Weg übersprungen wurde (Server: versand.mjs, status("uebersprungen", { grund })). */
export const GRUND = {
  aus: "von dir abgeschaltet",
  keinWeg: "kein Weg eingerichtet (Adresse oder Gerät fehlt)",
  unbestaetigt: "E-Mail-Adresse noch nicht bestätigt",
  unzustellbar: "Adresse nicht erreichbar",
  kontingent: "Tagesgrenze erreicht",
  entwurf: "Plan noch nicht verbindlich",
  testraum: "im Testbetrieb nicht versendet",
  "testraum-grenze": "im Testbetrieb nicht versendet",
  "push-gesperrt": "Gerätemitteilungen sind zurzeit gesperrt",
  erloschen: "Anmeldung des Geräts erloschen",
  alt: "zu alt für eine Zustellung",
  altbestand: "zu alt für eine Zustellung",
  entfallen: "entfallen",
  erledigt: "bereits erledigt",
};

/** Der Satz zu einem Eintrag, etwa „E-Mail: zugestellt“; unbekannter Stand: null (nichts anzeigen). */
export function statusSatz(e) {
  if (!e || typeof e !== "object" || !KANAL[e.kanal]) return null;
  const k = KANAL[e.kanal];
  if (e.trocken === true) return `${k}: Probelauf, nichts versendet`;
  switch (e.stand) {
    case "zugestellt": return `${k}: zugestellt`;
    case "laeuft": return `${k}: wird zugestellt`;
    case "zurueckgestellt": return `${k}: noch nicht zugestellt, neuer Versuch folgt`;
    case "fehlgeschlagen": return `${k}: nicht zugestellt`;
    case "uebersprungen": return `${k}: nicht gesendet — ${GRUND[e.grund] || "übersprungen"}`;
    default: return null;
  }
}

/** Stand je Mitteilung: Kennung → Sätze (Mail vor Gerät). */
export function statusJeMitteilung(stand) {
  const aus = new Map();
  for (const e of Array.isArray(stand) ? stand : []) {
    const satz = statusSatz(e);
    if (!satz || typeof e.nachricht !== "string") continue;
    (aus.get(e.nachricht) || aus.set(e.nachricht, []).get(e.nachricht)).push({
      kanal: e.kanal,
      satz,
      stand: e.stand,
      ...(typeof e.grund === "string" && e.grund ? { grund: e.grund } : {}),
    });
  }
  for (const liste of aus.values()) liste.sort((a, b) => (a.kanal === "mail" ? 0 : 1) - (b.kanal === "mail" ? 0 : 1));
  return aus;
}

/** Hat ein Weg eine Zustellung verfehlt, die die Person erwartet hätte (fehlgeschlagen, zurückgestellt, erloschene Geräteanmeldung oder unzustellbare Adresse)? */
export const zustellProblem = (eintraege) => (eintraege || []).some(
  (x) => x.stand === "fehlgeschlagen"
    || x.stand === "zurueckgestellt"
    || (x.stand === "uebersprungen" && (x.grund === "erloschen" || x.grund === "unzustellbar")),
);
