import { randomUUID } from "node:crypto";
import { angezeigt, bereiche, vorlauf } from "./sla-wartung.mjs";
import { historieLesen } from "./alarm-historie.mjs";

export class Eingabefehler extends Error {}
function fordere(ok, text = "Bitte die Angaben und den aktuellen Stand prüfen.") {
  if (!ok) throw new Eingabefehler(text);
}
const zeit = (t) => Number.isSafeInteger(t) && t >= Date.UTC(2000, 0) && t < Date.UTC(2999, 0);
const betriebsart = ["wartung", "sicherheit", "stoerung", "ohne"];
const beschreibung = (x) => {
  fordere(Array.isArray(x) && x.length && x.length <= Object.keys(bereiche).length &&
    x.every((b) => typeof b === "string" && Object.hasOwn(bereiche, b)));
  return [...new Set(x)];
};
function plan(e, a, jetzt) {
  fordere(zeit(a.von) && zeit(a.bis) && a.bis > a.von && a.bis > jetzt);
  fordere(e.art !== "wartung" || a.von - jetzt >= vorlauf,
    "Eine reguläre Wartung braucht mindestens 48 Stunden Vorlauf.");
  e.von = a.von;
  e.bis = a.bis;
  e.planEnde = a.bis;
  e.bereiche = beschreibung(a.bereiche);
  e.angekuendigt = null;
  e.erinnerung = false;
}

export async function bearbeiten(store, buch, a, jetzt) {
  fordere(buch.version === a.version, "Die Angaben haben sich geändert. Bitte neu laden.");
  const neu = a.aktion === "anlegen";
  const e = neu ? { id: randomUUID(), art: a.art, ausfaelle: [], historie: [], post: [] }
    : buch.liste.find((x) => x.id === a.id);
  fordere(e && (neu || (betriebsart.includes(e.art) && !e.absage && !e.abschluss)));
  let grund = null;
  const lauf = e.ausfaelle.at(-1);
  const offen = lauf && !lauf.bis;
  switch (a.aktion) {
    case "anlegen":
      if (["messung", "kunde"].includes(a.art)) {
        fordere(zeit(a.von) && zeit(a.bis) && a.bis > a.von && a.bis <= jetzt);
        fordere(a.geprueft === true && typeof a.beleg === "string" && /^[A-Za-z0-9._:-]{3,80}$/.test(a.beleg),
          "Ein geprüfter Nachweis mit Referenz ist erforderlich.");
        Object.assign(e, { von: a.von, bis: a.bis, beleg: a.beleg, bereiche: ["plattform"] });
      } else {
        fordere(betriebsart.includes(a.art));
        if (a.art === "stoerung") {
          const alarm = (await historieLesen(store)).ereignisse.find((x) => x.id === a.alarm);
          fordere(a.geprueft === true && alarm && zeit(a.von) && a.von <= jetzt &&
            !buch.liste.some((x) => x.alarm === a.alarm), "Bitte den betroffenen Alarm und Beginn prüfen.");
          e.alarm = alarm.id;
          e.bereiche = beschreibung(a.bereiche);
          e.von = e.beginn = a.von;
          e.bis = null;
          e.ausfaelle.push({ von: a.von });
        } else plan(e, a, jetzt);
        grund = "Hinweis";
      }
      buch.liste.push(e);
      break;
    case "aendern":
      fordere(!e.beginn && e.von > jetzt);
      plan(e, a, jetzt);
      grund = "Änderung";
      break;
    case "absagen":
      fordere(!e.beginn);
      e.absage = jetzt;
      grund = "Absage";
      break;
    case "beginn":
      fordere(!e.beginn);
      e.beginn = jetzt;
      if (jetzt < e.von || jetzt >= e.bis) grund = "Geänderter Beginn";
      break;
    case "verzoegert":
      fordere(zeit(a.bis) && a.bis > jetzt && a.bis > (e.bis || e.von));
      e.bis = a.bis;
      grund = "Verzögerung";
      break;
    case "ausfall":
      fordere(e.beginn && !offen && e.art !== "ohne" && zeit(a.von) && a.von <= jetzt && a.von >= (lauf?.bis ?? e.beginn));
      e.ausfaelle.push({ von: a.von });
      break;
    case "wiederhergestellt":
      fordere(offen && zeit(a.bis) && a.bis <= jetzt && a.bis > lauf.von && a.geprueft === true);
      lauf.bis = a.bis;
      break;
    case "abschluss":
      fordere(e.beginn && !offen && a.geprueft === true, "Bitte die Behebung prüfen und offene Ausfallzeiten abschließen.");
      e.abschluss = jetzt;
      grund = "Abschluss";
      break;
    default: fordere(false);
  }
  e.aktualisiert = jetzt;
  e.historie.push({ aktion: a.aktion, am: jetzt, von: e.von, bis: e.bis, bereiche: e.bereiche });
  if (grund && e.art !== "ohne") {
    for (const p of e.post) if (!p.erledigt) p.ersetzt = true;
    auftrag(e, grund, jetzt);
  }
  buch.version++;
}

function auftrag(e, grund, jetzt) {
  e.post.push({ grund, am: jetzt, gesendet: [false, false], versuche: 0 });
}
export function erinnern(e, jetzt) {
  if (!angezeigt(e) || e.beginn || e.erinnerung || jetzt < e.von - 3600000 || jetzt >= e.von) return false;
  e.erinnerung = true;
  auftrag(e, "Erinnerung", jetzt);
  return true;
}
