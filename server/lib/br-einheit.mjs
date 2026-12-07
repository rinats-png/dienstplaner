/* ==========================================================================
   F32 (W198): GELTUNGSBEREICH EINES BETRIEBSRATSZUGANGS OHNE PERSON — Inventur und Festlegung durch die Leitung
   (dunkel hinter CENTRIC_BR_GELTUNG_SERVER; docs/acc45/F32-BR-GELTUNG.md, Einschaltvoraussetzung 1 und 2)

   Die Anmeldung übernimmt `einheit ?? gruppe` des Zugangs als Sitzungseinheit (daten.mjs, Anmeldung); sicht.mjs
   (brGeltung, BR_BETRIEBSWEIT) begrenzt danach die Antwort. Dieses Modul liest und prüft nur — das Schreiben steht in
   POST /api/zugang-br-einheit (merge-sicher über kontoAendern, protokolliert).
   ========================================================================== */
import { brGeltung, BR_BETRIEBSWEIT } from "./sicht.mjs";
import { imBetrieb, gemeinsamerCode } from "./b3-assistent.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { codeBindung } from "./erstbefuellung.mjs";

export const BR_EINHEIT_UNGUELTIG = "BR_EINHEIT_UNGUELTIG";
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ohnePerson = (p) => p === null || p === undefined || p === "";
const TAG = /^\d{4}-\d{2}-\d{2}/;

/** Hat der Betrieb eine Einheit mit der Kennung „ALLE“? @param {any} betrieb */
const alleAlsEinheit = (betrieb) => (Array.isArray(betrieb && betrieb.einheiten) ? betrieb.einheiten : [])
  .some((x) => istObjekt(x) && String(x.id) === BR_BETRIEBSWEIT);

/** Gespeicherte Einräumung eines Zugangs — wie die Anmeldung (`einheit` vor `gruppe`). @param {any} k */
export const brKontoEinheit = (k) => (istObjekt(k) ? (k.einheit ?? k.gruppe ?? null) : null);

/** Ein zulässiger neuer Wert: genau eine Einheit des eigenen Betriebs oder „ALLE“; sonst null. @param {any} wert @param {any} betrieb */
export function brEinheitWert(wert, betrieb) {
  /* Opus-Punkt 2: Trägt eine Einheit die Kennung „ALLE“, wäre der Wert mehrdeutig (die Sicht liest „ALLE“ betriebsweit). */
  if (alleAlsEinheit(betrieb)) return wert === BR_BETRIEBSWEIT ? null : (typeof wert === "string" && wert ? brGeltung(betrieb, { einheit: wert }).einheit : null);
  if (wert === BR_BETRIEBSWEIT) return BR_BETRIEBSWEIT;
  if (typeof wert !== "string" || !wert) return null;
  return brGeltung(betrieb, { einheit: wert }).einheit;
}

/** Art der gespeicherten Einräumung: einheit | alle | mehrdeutig („ALLE“ und eine Einheit dieser Kennung) | keine | unbekannt
 *  (auch fremde oder doppelte Einheit). @param {any} betrieb @param {any} k */
export function brEinheitArt(betrieb, k) {
  const e = brKontoEinheit(k);
  if (e === BR_BETRIEBSWEIT) return alleAlsEinheit(betrieb) ? "mehrdeutig" : "alle";
  if (e === null || e === undefined || e === "") return "keine";
  return brGeltung(betrieb, { einheit: e }).einheit ? "einheit" : "unbekannt";
}

/** W225: Zugänge OHNE Betriebskennung zählen für die BR-Wege nur, solange sie eindeutig auf einen Betrieb zeigen
 *  (codeBindung: genau ein Betrieb, Stelle 0, Folge unverändert). Sonst ordnete allein die Stelle sie zu, und die Leitung
 *  eines anderen Betriebs sähe oder änderte sie. Zugänge mit Kennung bleiben unverändert. @param {Record<string, any>} konten @param {any} bestand */
export function brKontenGebunden(konten, bestand) {
  return Object.fromEntries(Object.entries(istObjekt(konten) ? konten : {})
    .filter(([, k]) => istObjekt(k) && (!!k.mandantId || codeBindung(bestand, k).ok)));
}

/** Ein wirksamer Betriebsratszugang ohne Person dieses Betriebs? */
const brOhnePerson = (k, raum, ort, jetztMs) => imBetrieb(k, raum, ort) && k.rolle === "betriebsrat" && ohnePerson(k.person)
  && gemeinsamerCode(k, jetztMs);

/**
 * Inventur-Hilfe für die Leitung (rein): alle wirksamen BR-Codes ohne Person des eigenen Betriebs mit Einräumung und Art;
 * `offen` zählt die Codes ohne eindeutige Einräumung (keine, unbekannt) — sie bekämen mit dem Schalter keine Einzelpersonendaten.
 * Keine Codes, keine Prüfsummen: nur die gekürzte Kennung (wie /api/zugaenge-gemeinsam).
 * @param {Record<string, any>} konten @param {string} raum @param {{ betrieb: any, index: number }} ort @param {number} jetztMs
 */
export function brZugangsInventur(konten, raum, ort, jetztMs) {
  const codes = Object.entries(istObjekt(konten) ? konten : {})
    .filter(([, k]) => brOhnePerson(k, raum, ort, jetztMs))
    .map(([h, k]) => {
      const e = brKontoEinheit(k);
      return { ...(String(h).startsWith("p1:") ? { kennung: String(h).slice(-8) } : { kennung: null, aelter: true }),
        einheit: typeof e === "string" || typeof e === "number" ? String(e) : null, art: brEinheitArt(ort.betrieb, k),
        seit: typeof k.angelegt === "string" && TAG.test(k.angelegt) ? betriebstag(new Date(k.angelegt)) : null };
    })
    .sort((a, b) => String(a.kennung || "").localeCompare(String(b.kennung || "")));
  const einheiten = (Array.isArray(ort.betrieb && ort.betrieb.einheiten) ? ort.betrieb.einheiten : [])
    .filter((x) => istObjekt(x) && x.id !== undefined && x.id !== null).map((x) => ({ id: String(x.id), name: typeof x.name === "string" ? x.name : String(x.id) }));
  return { codes, offen: codes.filter((c) => c.art === "keine" || c.art === "unbekannt" || c.art === "mehrdeutig").length,
    einheiten: einheiten.filter((x) => x.id !== BR_BETRIEBSWEIT) };
}

/**
 * Das Ziel einer Festlegung: genau ein wirksamer BR-Code ohne Person des eigenen Betriebs mit dieser gekürzten Kennung
 * (nur umgeschlüsselte Codes „p1:“; ein älterer Code bleibt beim Verwalterweg). Sonst null.
 * @param {Record<string, any>} konten @param {string} raum @param {{ betrieb: any, index: number }} ort @param {string} kurz @param {number} jetztMs
 */
export function brZielFinden(konten, raum, ort, kurz, jetztMs) {
  const ende = String(kurz || "").toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(ende)) return null;
  const treffer = Object.entries(istObjekt(konten) ? konten : {})
    .filter(([h, k]) => String(h).startsWith("p1:") && String(h).endsWith(ende) && brOhnePerson(k, raum, ort, jetztMs));
  return treffer.length === 1 ? { schluessel: treffer[0][0], konto: treffer[0][1] } : null;
}

/**
 * W213 (N-04 b): Der Zugang mit vorbereiteter Zuständigkeit (rein). Nur `zustaendigkeitVorbereitet`; `gruppe` und `einheit` (die Einräumung
 * der Anmeldung) und damit alle wirksamen Rechte bleiben. `wert` null entfernt die Vorbereitung.
 * @param {any} k @param {string | null} wert @param {{ am: string, durch: string }} von
 */
export function brVorbereitungSetzen(k, wert, { am, durch }) {
  const { zustaendigkeitVorbereitet, ...rest } = k; // eslint-disable-line no-unused-vars
  return wert === null ? rest : { ...rest, zustaendigkeitVorbereitet: { einheit: wert, am, durch: String(durch || "Leitung").slice(0, 80) } };
}

/** Der geänderte Zugang (rein): `gruppe` wie /einrichten; eine vorhandene Feldeinheit wird mitgesetzt (sie ginge vor). */
export function brEinheitSetzen(k, wert, { am, durch }) {
  return { ...k, gruppe: wert, ...(Object.prototype.hasOwnProperty.call(k, "einheit") ? { einheit: wert } : {}),
    geltungGesetzt: { am, durch: String(durch || "Leitung").slice(0, 80) } };
}
