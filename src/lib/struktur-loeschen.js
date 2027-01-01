/* Folgen beim Entfernen einer Qualifikation oder Einheit (Einstellungen > Struktur und Regelwerk).

   Bis hierher entfernte der Knopf mit dem Kreuz eine Qualifikation sofort und ohne Frage: von allen Personen, aus den Mindestanforderungen
   der Dienstarten, auch eine als Nachweis nach § 34a GewO gekennzeichnete — die Prüfung hätte danach still nichts mehr geprüft. Bei den Einheiten
   fehlten zwei Schutzregeln, die der Server schon hat (Objekte und Posten) beziehungsweise die der Betrieb braucht (mindestens eine Einheit;
   ohne sie bricht schon „Person hinzufügen“). Hier stehen die reinen Zählungen und Texte; verbindlich bleibt der Server (org.edit,
   Löschschutz der Einheiten in server/lib/rechte.mjs). Gespeicherte Nachweise der Personen bleiben als Daten erhalten: Ein Löschweg für
   personenbezogene Daten ist hiermit nicht verbunden. */
import { S34A_MARKEN } from "../../server/lib/s34a.mjs";

const liste = (x) => (Array.isArray(x) ? x : []);

/**
 * Was ein Entfernen der Qualifikation betrifft.
 * @param {any} m Betrieb @param {string} id Kennung der Qualifikation
 * @returns {{ name: string, personen: number, dienstarten: number, aufgaben: number, nachweise: number, s34a: boolean } | null} null: unbekannt
 */
export function qualLoeschFolgen(m, id) {
  const q = liste(m && m.qualifikationen).find((x) => x && String(x.id) === String(id));
  if (!q) return null;
  const personen = liste(m.personen).filter((p) => p && !p.anonym && liste(p.qualifikationen).some((x) => String(x) === String(id))).length;
  const dienstarten = liste(m.dienstarten).filter((d) => d && d.mindestQual && Number(d.mindestQual[id]) > 0).length;
  const aufgaben = liste(m.aufgaben).filter((a) => a && a.qualifikationId !== null && a.qualifikationId !== undefined && String(a.qualifikationId) === String(id)).length;
  const nachweise = liste(m.personen).filter((p) => p && liste(p.qualNachweise)
    .some((n) => n && String(n.qualId) === String(id) && (n.vorhanden === true || n.ablauf || String(n.datei || "").trim()))).length;
  return { name: String(q.name || q.kurz || id), personen, dienstarten, aufgaben, nachweise, s34a: S34A_MARKEN.includes(q.s34a) };
}

/** Der Satz der Rückfrage vor dem Entfernen. */
export function qualLoeschText(f) {
  const z = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const teile = [];
  if (f.personen) teile.push(`sie wird bei ${z(f.personen, "Person", "Personen")} entfernt`);
  if (f.dienstarten) teile.push(`sie entfällt als Mindestanforderung in ${z(f.dienstarten, "Dienstart", "Dienstarten")}`);
  if (f.aufgaben) teile.push(`sie entfällt als Zuordnung in ${z(f.aufgaben, "Aufgabe", "Aufgaben")}`);
  return [`Die Qualifikation „${f.name}" entfernen?`,
    teile.length ? `Folgen: ${teile.join("; ")}. Die Planung und die Prüfung rechnen danach ohne sie.` : "Sie ist keiner Person und keiner Dienstart zugeordnet.",
    f.nachweise ? `Gespeicherte Nachweise von ${z(f.nachweise, "Person", "Personen")} bleiben als Daten erhalten, sind aber nicht mehr zu sehen.` : "",
    f.s34a ? "ACHTUNG: Sie ist als Nachweis nach § 34a GewO gekennzeichnet. Ohne sie prüft CENTRIC diesen Nachweis nicht mehr." : "",
  ].filter(Boolean).join("\n\n");
}

/** Wie viele Objekte und Posten sind der Einheit zugeordnet (Löschschutz wie am Server, modul-posten.mjs). */
export function objektVerweise(m, id) {
  return liste(m && m.objekte).reduce((n, o) => (!o || typeof o !== "object" ? n : n + (String(o.einheitId) === String(id) ? 1 : 0)
    + liste(o.posten).filter((p) => p && typeof p === "object" && String(p.einheitId) === String(id)).length), 0);
}

/**
 * Hindernis, die Einheit zu entfernen, soweit es nicht schon die Personen oder Rotationen sind; sonst null.
 * Der Betrieb behält mindestens eine Einheit (ohne sie fehlt jeder Ort für neue Personen); eine Pool-Einheit zählt dafür nicht.
 * @returns {string | null}
 */
export function einheitLoeschHindernis(m, id) {
  const einheiten = liste(m && m.einheiten).filter(Boolean);
  if (!einheiten.some((e) => String(e.id) === String(id))) return null;
  if (!einheiten.some((e) => String(e.id) !== String(id) && !e.pool)) {
    const label = (m && m.einheitLabel) || "Einheit";
    return `Der Betrieb braucht mindestens eine Einheit (${label}). Erst eine weitere anlegen, dann diese entfernen.`;
  }
  const n = objektVerweise(m, id);
  if (n) return `${n === 1 ? "Ein Objekt oder Posten ist" : `${n} Objekte oder Posten sind`} der Einheit zugeordnet. Erst die Zuordnung lösen.`;
  return null;
}
