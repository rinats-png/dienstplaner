/* ==========================================================================
   NACHTRAGSPROTOKOLL — Datenschutzwege (W198 zu F31 b, W189; dunkel: das Feld entsteht nur mit CENTRIC_PLAN_NACHTRAG)

   Das Nachtragsprotokoll `planNachtraege` (lib/plan-nachtrag.mjs) trägt Personenbezug: Zelle „Person|Tag“, `von` (Kennung
   der handelnden Person), alter und neuer Dienst (nur Code) und den Freitext `grund`. Dieses Blattmodul (keine Importe,
   kein Importzyklus mit aufbewahrung.mjs) liefert die drei Datenschutzwege:

   - Aufbewahrung/Löschlauf: ein Eintrag geht mit der Frist der Plandaten — nach dem Tag SEINER Zelle, genau wie die
     Abweichung selbst (`tag < Stichtag`, also auch im Grenzmonat tagesgenau; ein Monat wird nie als Ganzes gerechnet).
     Ein Eintrag ohne lesbaren Tag bleibt liegen (nie still löschen, wie die Plandaten).
   - Anonymisierung ausgeschiedener Personen: Einträge zu ihrer Zelle verlieren den Freitext (`grund`, kann den Namen
     tragen); Schlüssel und Codes bleiben pseudonym wie in `abweichungen`. `von` ist eine Kennung und bleibt pseudonym.
   - Auskunft (Art. 15): nur Einträge zur eigenen Zelle; `von` nur als „selbst“ oder Rolle; der Grund nur, wenn die Person
     ihn selbst geschrieben hat — fremde Gründe können Dritte nennen (Art. 15 Abs. 4 DSGVO), die Leitung gibt sie nach Prüfung heraus.

   Ohne das Feld ändert sich nichts (bytegleich), deshalb braucht keiner der Wege den Schalter: Auch nach dem Abschalten
   bleiben vorhandene Einträge unter Frist, Anonymisierung und Auskunft.
   ========================================================================== */

export const NACHTRAG_FELD = "planNachtraege";
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Tag und Person der Zelle eines Eintrags (null, wenn unlesbar). @param {any} e */
export function nachtragZelle(e) {
  if (!objekt(e) || typeof e.k !== "string") return null;
  const [person, tag] = e.k.split("|");
  return TAG.test(String(tag)) && person ? { person, tag } : null;
}

/**
 * Was der Löschlauf am Protokoll tut (ohne zu ändern): fällige Einträge (Zellentag vor dem Stichtag) und Einträge
 * anonymisierter Personen, die noch einen Grund tragen.
 * @param {any} liste @param {{ stichtag?: (string|null), anonym?: Set<string> }} o
 * @returns {{ liste: any[], entfernt: number, geleert: number }}
 */
export function nachtraegeKuerzen(liste, { stichtag = null, anonym = new Set() } = {}) {
  if (!Array.isArray(liste)) return { liste, entfernt: 0, geleert: 0 };
  let entfernt = 0, geleert = 0;
  const aus = [];
  for (const e of liste) {
    const z = nachtragZelle(e);
    if (z && stichtag && z.tag < stichtag) { entfernt++; continue; }
    if (z && anonym.has(String(z.person)) && typeof e.grund === "string" && e.grund) {
      geleert++;
      aus.push({ ...e, grund: "", grundGeloescht: true });
      continue;
    }
    aus.push(e);
  }
  return { liste: aus, entfernt, geleert };
}

/** Kennungen der anonymisierten Personen eines Betriebs. @param {any} personen */
export const anonymeKennungen = (personen) => new Set((Array.isArray(personen) ? personen : [])
  .filter((p) => objekt(p) && p.anonym === true).map((p) => String(p.id)));

/** Hinweis der Auskunft zu fremden Gründen. */
export const NACHTRAG_AUSKUNFT_HINWEIS = "Nachträgliche Änderungen deines Dienstplans (Plan-Nachtrag): Tag, alter und neuer Dienst, "
  + "wann und durch wen (Rolle). Den Grund enthält die Auskunft nur, wenn du ihn selbst geschrieben hast — Gründe anderer "
  + "Personen können Angaben zu Dritten tragen (Art. 15 Abs. 4 DSGVO); die Leitung gibt sie nach Prüfung heraus.";

/**
 * Einträge zur eigenen Zelle für die Auskunft.
 * @param {any} liste @param {string|number} pid @param {Map<string, string|null>} rollen Kennung → Rolle
 */
export function nachtraegeFuerAuskunft(liste, pid, rollen) {
  if (!Array.isArray(liste) || pid === null || pid === undefined || pid === "") return [];
  const ich = String(pid);
  return liste.map((e) => ({ e, z: nachtragZelle(e) })).filter(({ z }) => z && z.person === ich)
    .map(({ e, z }) => {
      const selbst = e.von !== null && e.von !== undefined && String(e.von) === ich;
      const von = e.von === null || e.von === undefined ? null : selbst ? "selbst" : (rollen.get(String(e.von)) || "andere Person");
      return { datum: z.tag, alt: e.alt ?? null, neu: e.neu ?? null, am: typeof e.am === "string" ? e.am : null, von,
        ...(selbst && typeof e.grund === "string" ? { grund: e.grund } : {}), ...(e.grundGeloescht === true ? { grundGeloescht: true } : {}) };
    })
    .sort((a, b) => a.datum.localeCompare(b.datum) || String(a.am).localeCompare(String(b.am)));
}
