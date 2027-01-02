/* ==========================================================================
   B-3 (b) — ÜBERGANG 60 TAGE JE BETRIEB: AB TAG 61 HINWEIS, KEIN ENTZUG
   (Betreiberentscheidung 04.12.2026 Nr. 6 b; KENNUNG-E-5: 60 Kalendertage ab Aktivierung je Betrieb)

   - Aktivierung: einstellungen.entwurfsmodell { aktiv: true, am } (entwurfsmodell-aktivierung.mjs). Tag 1 ist der
     Kalendertag der Aktivierung in Europe/Berlin (betriebstag), gezählt in Kalendertagen; ab Tag 61 ist der Hinweis
     fällig. Ohne Aktivierung nie (heute: ENTWURFSMODELL_AN aus — also dunkel).
   - Hinweis an die Leitung: je aktive Leitung eine Mitteilung der Art `zugangUebergang`, nur in der App (keine Zustellart
     in ZUSTELLARTEN → weder Mail noch Push), feste Kennung je Betrieb und Person (n-b3uebergang-…, nurVomServer),
     `quelle` vom Server (der Client ändert daran nur „gelesen“, mitteilungenVorfiltern).
   - Einmalig über eine eigene Marke im Betrieb: einstellungen.entwurfsmodell.uebergangGemeldet { am, fuer } (fuer = die
     Aktivierung, für die gemeldet wurde). Das ganze entwurfsmodell ist Serverfeld (rechte.mjs entwurfsmodellAusGespeichert),
     ein PUT ändert die Marke nicht. Gelöschte Mitteilungen kommen nicht wieder; eine neue Aktivierung meldet neu.
     Nur, wenn der Betrieb noch gemeinsam nutzbare Codes hat (ohne Person oder mit Platzhalterperson).
   - Ausweis in der Inventur (/lage): je Betrieb `uebergang: { tag, faellig }`, Summe `uebergangFaellig`.
   - Kein automatischer Entzug, kein neuer Zugangsweg: Codes werden nur gezählt, nie geändert. Die Umstellung auf
     persönliche Zugänge (Einladung, WP-18) bleibt Sache der Leitung.
   ========================================================================== */
import { alleKontenStreng } from "./konten.mjs";
import { codeBindung } from "./erstbefuellung.mjs";
import { zugangsInventur } from "./zugangsinventur.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";

export const UEBERGANG_TAGE = 60;
export const UEBERGANG_ART = "zugangUebergang";
export const UEBERGANG_QUELLE = "b3uebergang";
const TAG_MS = 86400000;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Kalendertag „JJJJ-MM-TT“ als fortlaufende Tageszahl. */
const tagNr = (t) => Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10))) / TAG_MS;
const entwurfsmodell = (m) => (istObjekt(m) && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.entwurfsmodell)
  ? m.einstellungen.entwurfsmodell : null);

/** Tag der Übergangsfrist (1 = Berliner Kalendertag der Aktivierung) oder null ohne Aktivierung.
    @param {any} m @param {number} jetztMs */
export function uebergangTag(m, jetztMs) {
  const e = entwurfsmodell(m);
  if (!e || e.aktiv !== true || typeof e.am !== "string") return null;
  const seit = Date.parse(e.am);
  if (!Number.isFinite(seit) || jetztMs < seit) return null;
  return tagNr(betriebstag(new Date(jetztMs))) - tagNr(betriebstag(new Date(seit))) + 1;
}
/** Schon gemeldet für diese Aktivierung (eigene Marke im Betrieb)? */
export const uebergangGemeldet = (m) => { const e = entwurfsmodell(m);
  return !!e && istObjekt(e.uebergangGemeldet) && e.uebergangGemeldet.fuer === e.am; };
/** Ist der Hinweis fällig (ab Tag 61)? */
export const uebergangFaellig = (m, jetztMs) => { const t = uebergangTag(m, jetztMs); return t !== null && t > UEBERGANG_TAGE; };

/** Passt ein Betrieb der Inventur (Kennung oder „#Index“) zu diesem Betrieb des Raums? */
const passt = (b, m, i) => b.betrieb === String(m && m.id) || b.betrieb === `#${i}`;
const gemeinsam = (b) => (Number(b.ohnePerson) || 0) + (Number(b.mitPlatzhalter) || 0);

/** Die Mitteilungen an die aktiven Leitungen (ohne schon vorhandene). Rein. */
export function uebergangMeldungen(m, heute) {
  const da = new Set((Array.isArray(m.nachrichten) ? m.nachrichten : []).filter(istObjekt).map((x) => String(x.id)));
  const aktiv = (p) => istObjekt(p) && p.rolle === "leitung" && !p.anonym && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);
  return (Array.isArray(m.personen) ? m.personen : []).filter(aktiv)
    .map((p) => servermitteilung({ id: `n-b3uebergang-${String(m.id)}-${String(p.id)}`, personId: p.id, art: UEBERGANG_ART,
      titel: "Gemeinsame Zugangscodes: bitte auf persönliche Zugänge umstellen",
      text: "Die Übergangsfrist von 60 Tagen seit der Aktivierung ist vorbei. In diesem Betrieb gibt es noch Zugangscodes, die "
        + "nicht an eine Person gebunden sind. Sie bleiben gültig und werden nicht entzogen; für das Veröffentlichen, den "
        + "Entwurf und die Planer-Übernahme zählen sie aber nicht als Person. Bitte die Beschäftigten persönlich einladen "
        + "und die gemeinsamen Codes danach sperren.",
      ziel: "betrieb", quelle: { art: UEBERGANG_QUELLE } }))
    .filter((n) => !da.has(String(n.id)));
}

/**
 * Lauf (Aufräumtakt): für jeden Betrieb mit gemeinsamen Codes und fälligem Übergang die Mitteilungen schreiben.
 * Ändert keine Codes. @param {any} store @param {{ jetzt?: Date, abbruch?: () => boolean }} [o] @returns {Promise<{ gemeldet: number, fehler: number, abgebrochen?: boolean }>}
 */
export async function uebergangLauf(store, { jetzt = new Date(), abbruch = () => false } = {}) {
  if (abbruch()) return { gemeldet: 0, fehler: 0, abgebrochen: true };
  const konten = await alleKontenStreng(store);
  const inv = zugangsInventur(konten, { jetzt: jetzt.getTime() });
  const raeume = [...new Set(inv.betriebe.filter((b) => gemeinsam(b) > 0).map((b) => b.raum))];
  const heute = betriebstag(jetzt);
  let gemeldet = 0, fehler = 0, abgebrochen = false;
  for (const raum of raeume) {
    if (abbruch()) { abgebrochen = true; break; }
    try {
      await unterRaumsperre(raum, async () => {
        if (abbruch()) { abgebrochen = true; return; }
        const mit = await bestandLesenStreng(store, raum);
        const liste = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand.mandanten : [];
        let neu = 0, geaendert = 0;
        /* W243: gemeldet wird nur für Codes, die nach der Regel der Anmeldung noch zu diesem Betrieb gehören. */
        const gebunden = zugangsInventur(Object.fromEntries(Object.entries(konten)
          .filter(([, k]) => k && k.bestand === raum && codeBindung(mit && mit.bestand, k).ok)), { jetzt: jetzt.getTime() });
        const laufend = new Set();
        for (const m of liste) {
          if (istObjekt(m) && m.id !== undefined && m.id !== null && await vertragLaufendFuerHintergrund(store, raum, m.id, heute)) {
            laufend.add(m.id);
          }
        }
        const mandanten = liste.map((m, i) => {
          if (!istObjekt(m) || !laufend.has(m.id) || !uebergangFaellig(m, jetzt.getTime()) || uebergangGemeldet(m)) return m;
          if (!gebunden.betriebe.some((b) => passt(b, m, i) && gemeinsam(b) > 0)) return m;
          const n = uebergangMeldungen(m, heute);
          const e = entwurfsmodell(m);
          /* Die Marke auch ohne neue Mitteilung (keine aktive Leitung, schon vorhanden): gemeldet ist gemeldet. */
          const marke = { ...m.einstellungen, entwurfsmodell: { ...e, uebergangGemeldet: { am: jetzt.toISOString(), fuer: e.am } } };
          neu += n.length;
          geaendert += 1;
          return { ...m, einstellungen: marke, nachrichten: [...(Array.isArray(m.nachrichten) ? m.nachrichten : []), ...n] };
        });
        if (!geaendert) return;
        if (abbruch()) { abgebrochen = true; return; }
        const erg = await bestandSchreiben(store, raum, { ...mit.bestand, mandanten }, { erwarteterStand: mit.stand, durch: "B-3 Übergang" });
        if (erg && erg.ok === false) { fehler += 1; return; }
        gemeldet += neu;
      });
    } catch { fehler += 1; }
  }
  return abgebrochen ? { gemeldet, fehler, abgebrochen: true } : { gemeldet, fehler };
}

/**
 * Ausweis in der Inventur: je Betrieb mit gemeinsamen Codes Tag und Fälligkeit (liest die Bestände dieser Räume).
 * Unlesbar: ohne Angabe. @param {any} store @param {any} inv zugangsInventur(…) @param {number} jetztMs
 */
export async function inventurMitUebergang(store, inv, jetztMs) {
  if (!istObjekt(inv) || !Array.isArray(inv.betriebe)) return inv;
  const cache = new Map();
  let faellig = 0, mitTag = 0;
  const betriebe = [];
  for (const b of inv.betriebe) {
    if (gemeinsam(b) <= 0) { betriebe.push(b); continue; }
    if (!cache.has(b.raum)) cache.set(b.raum, await bestandLesenStreng(store, b.raum).catch(() => null));
    const mit = cache.get(b.raum);
    const liste = mit && mit.bestand && Array.isArray(mit.bestand.mandanten) ? mit.bestand.mandanten : [];
    const i = liste.findIndex((m, j) => passt(b, m, j));
    const tag = i >= 0 ? uebergangTag(liste[i], jetztMs) : null;
    if (tag === null) { betriebe.push(b); continue; }
    const f = tag > UEBERGANG_TAGE;
    mitTag += 1;
    if (f) faellig += 1;
    betriebe.push({ ...b, uebergang: { tag, faellig: f } });
  }
  /* Ohne aktivierten Betrieb bleibt die Inventur unverändert (B3-1). */
  return mitTag ? { ...inv, betriebe, summe: { ...inv.summe, uebergangFaellig: faellig } } : inv;
}
