/* Stammdaten einer Person (Vorname, Nachname, Funktion, Personalnummer) bearbeiten.

   Bis hierher legte die Oberfläche eine Person an, ließ aber weder einen Tippfehler im Namen noch eine geänderte Funktion
   noch die Personalnummer zu — die Lohnausgabe verlangt die Nummer, der Server prüft sie seit dem Datenreview PR #130
   (Eindeutigkeit je Betrieb, Verlauf früherer Nummern). Diese Datei ist die reine Prüfung vor dem Speichern; die
   Verbindlichkeit liegt weiter beim Server (server/lib/personalnummer.mjs, server/lib/rollenvergabe.mjs → Rang einer
   Leitung, server/lib/rechte.mjs → staff.edit).

   Die E-Mail-Adresse gehört nicht hierher: Sie ist die Anmeldeadresse der Person und ändert nur sie selbst
   (Einstellungen; der Betreiber wird unterrichtet). */
import { personalnummerNorm, personalnummerText } from "../../server/lib/personalnummer.mjs";
import { darf, krankRolle } from "./berechtigung.js";

export const NAME_MAX = 80;
export const FUNKTION_MAX = 60;
export const PERSONALNUMMER_MAX = 40;   // wie PN_MAX im Serverweg der Kontowiederherstellung

/* Steuerzeichen und Zeilenumbrüche sind in keinem dieser Felder sinnvoll. */
// eslint-disable-next-line no-control-regex
const STEUER = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]");
/* Die Personalnummer geht in die Lohnausgabe (CSV): Buchstaben, Ziffern, Leerzeichen und . _ / - ; kein Anfang mit einem Zeichen,
   das eine Tabellenkalkulation als Formel liest. */
const NUMMER_FORM = /^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u;

/** Das Formular aus dem Bestand: alles Zeichenketten. */
export function stammdatenFormular(p) {
  return { vorname: String((p && p.vorname) || ""), nachname: String((p && p.nachname) || ""),
    funktion: String((p && p.funktion) || ""), personalnummer: String((p && p.personalnummer) || "") };
}

/**
 * Darf diese Sitzung die Stammdaten der Person ändern? Wie der Server: staff.edit (Leitung, Planung, Kundenrolle);
 * an einer Leitung ändert niemand mit niedrigerem Rang etwas (server/lib/rollenvergabe.mjs); eine anonymisierte Person
 * bleibt, wie sie ist. Die Schichtverantwortung bekommt den Block nicht (kein staff.edit).
 */
export function stammdatenAenderbar(sitz, p) {
  if (!sitz || !sitz.person || !p || p.anonym === true) return false;
  if (!darf(sitz, "staff.edit")) return false;
  if (p.rolle === "leitung" && !["leitung", "kunde"].includes(krankRolle(sitz))) return false;
  return true;
}

/**
 * Form und Eindeutigkeit einer (getrimmten) Personalnummer im Betrieb; null, wenn sie passt. `p` ist die Person im Bestand
 * (bei einer neuen Person `{}`): Die eigene Nummer ist nie ein Doppel, eine vergebene Nummer fällt nicht weg.
 * @returns {string | null}
 */
export function personalnummerFehler(m, p, nummer) {
  const alt = personalnummerNorm(p && p.personalnummer);
  /* Eine übernommene Nummer (Import) bleibt, wie sie ist, auch wenn sie dieser Form nicht entspricht: geprüft wird, was sich ändert. */
  if (nummer !== String((p && p.personalnummer) ?? "").trim()) {
    if (STEUER.test(nummer)) return "Die Personalnummer enthält Zeichen, die nicht erlaubt sind.";
    if (nummer.length > PERSONALNUMMER_MAX) return `Die Personalnummer darf höchstens ${PERSONALNUMMER_MAX} Zeichen lang sein.`;
    if (nummer && !NUMMER_FORM.test(nummer))
      return "Die Personalnummer darf Buchstaben, Ziffern, Leerzeichen sowie . _ / - enthalten und beginnt mit einem Buchstaben oder einer Ziffer.";
  }
  /* Eine vergebene Nummer ändert sich, sie fällt nicht weg: Ohne Nummer wäre die Person in der Lohnausgabe nicht zu führen. */
  if (!nummer && alt) return "Eine vergebene Personalnummer lässt sich ändern, aber nicht leeren.";
  if (nummer && personalnummerNorm(nummer) !== alt) {
    const doppelt = ((m && m.personen) || []).some((x) => x && String(x.id) !== String((p && p.id) ?? "") && personalnummerNorm(x.personalnummer) === personalnummerNorm(nummer));
    if (doppelt) return personalnummerText({ personalnummer: nummer });
  }
  return null;
}

/**
 * Prüft die Eingaben gegen den Bestand. Liefert nur, was sich ändert.
 * @param {any} m Betrieb @param {any} p Person (Bestand) @param {{vorname:string,nachname:string,funktion:string,personalnummer:string}} roh
 * @returns {{ ok: true, felder: Record<string,string>, geaendert: boolean } | { ok: false, feld: string, fehler: string }}
 */
export function stammdatenPruefen(m, p, roh) {
  const r = roh || {};
  const vorname = String(r.vorname ?? "").trim(), nachname = String(r.nachname ?? "").trim();
  const funktion = String(r.funktion ?? "").trim(), nummer = String(r.personalnummer ?? "").trim();
  for (const [feld, wert, max, name] of [["vorname", vorname, NAME_MAX, "Der Vorname"], ["nachname", nachname, NAME_MAX, "Der Nachname"],
    ["funktion", funktion, FUNKTION_MAX, "Die Funktion"]]) {
    if (STEUER.test(wert)) return { ok: false, feld, fehler: `${name} enthält Zeichen, die nicht erlaubt sind.` };
    if (wert.length > max) return { ok: false, feld, fehler: `${name} darf höchstens ${max} Zeichen lang sein.` };
  }
  if (!vorname) return { ok: false, feld: "vorname", fehler: "Bitte einen Vornamen angeben." };
  if (!nachname) return { ok: false, feld: "nachname", fehler: "Bitte einen Nachnamen angeben." };
  const nrFehler = personalnummerFehler(m, p, nummer);
  if (nrFehler) return { ok: false, feld: "personalnummer", fehler: nrFehler };
  const neu = { vorname, nachname, funktion, personalnummer: nummer };
  const vorher = stammdatenFormular(p);
  const felder = {};
  for (const k of Object.keys(neu)) if (neu[k] !== vorher[k]) felder[k] = neu[k];
  return { ok: true, felder, geaendert: Object.keys(felder).length > 0 };
}
