/* ==========================================================================
   AUSNAHMEWEG ART. 16/17/18 DSGVO — reine Hilfen der Oberfläche (WP-19.0,
   zweiter Opus-Review / Betreiber-Ergänzung A6)

   Die Karte in kern.jsx (AusnahmewegKarte) baut hieraus die Angabe für den
   Schreibweg (server/lib/modulschreibwege.mjs): Art, Grund als Kategorie,
   optionales Aktenzeichen, genau die ausgewählten Datensätze — und die
   Änderung am Betrieb dazu. Der Server prüft alles noch einmal.

   Die Angabe ist kein Betriebsfeld. Sie geht mit dem Speichervorgang hinaus,
   der die Änderung enthält (mitEinmaligerAngabe, src/speicher.js) — nie in
   den lokalen Stand. Sonst ginge sie mit jedem späteren Speichern wieder mit,
   und der Server wiese ab (H1). Verworfen wird sie erst, wenn der Server
   annimmt (200) oder abweist (403/409); Wiederholungen nach Netz-, Server-
   oder Sitzungsfehler schicken sie erneut mit (dritter Review F2).

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulVon, modulNurLesen, BRANCHENMODULE, AUSNAHME_GRUENDE, AUSNAHME_GRUND_ARTEN, AKTENZEICHEN_MUSTER } from "../../server/lib/branchenmodule.mjs";
import { berichtigbareFelder } from "../../server/lib/modul-berichtigung.mjs";
import { postenAbschnitte, postenWertText, postenWertAusText } from "../../server/lib/modul-posten.mjs";

export { AUSNAHME_GRUENDE, AUSNAHME_GRUND_ARTEN, AKTENZEICHEN_MUSTER };

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const primitiv = (w) => typeof w === "string" || (typeof w === "number" && Number.isFinite(w));
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const json = (w) => JSON.stringify(w);

/**
 * Textformen je Modul und Personenfeld, deren Werte nicht nur Text oder Zahl sind (R2 posten, Option A): Die Karte zeigt den
 * Wert in dieser Form und liest den berichtigten Wert daraus zurück. `gleich` vergleicht nach Bedeutung (Reihenfolge der
 * Schlüssel im gespeicherten Abschnitt egal). Zulässig ist der Wert erst nach dem Wertschema der Registry und dem Server.
 */
const TEXTFORMEN = Object.freeze({
  "posten.postenPlan": Object.freeze({
    zeigen: postenWertText,
    lesen: postenWertAusText,
    gleich: (a, b) => { const x = postenAbschnitte(a), y = postenAbschnitte(b); return !!x && !!y && json(x) === json(y); },
    hinweis: "Form: ein Posten (z. B. po1) oder ein Postenwechsel „po1; 14:00 po2“ — erster Posten ab Dienstbeginn, dann je Wechsel Uhrzeit und Posten, durch Semikolon getrennt.",
  }),
});
/** Die Textform eines Felds oder null. @param {any} mod @param {string} feld */
const textformVon = (mod, feld) => (mod && typeof mod.id === "string" && hat(TEXTFORMEN, `${mod.id}.${feld}`) ? TEXTFORMEN[`${mod.id}.${feld}`] : null);

const WACHBUCH_ART_TEXT = Object.freeze({ vorkommnis: "Vorkommnis", kontrollgang: "Kontrollgang", uebergabe: "Übergabe", hinweis: "Hinweis" });
const ROTATION_ART_TEXT = Object.freeze({ einsatz: "Einsatz", zugehoerigkeit: "Zugehörigkeit", ziel: "Ziel" });
const TEXT_KURZ = 60;
const kurz = (t) => (t.length > TEXT_KURZ ? `${t.slice(0, TEXT_KURZ - 1)}…` : t);
const nameIn = (liste, id) => { const x = (Array.isArray(liste) ? liste : []).find((e) => istObjekt(e) && String(e.id) === String(id)); return x && (x.name || x.bezeichnung) ? String(x.name || x.bezeichnung) : ""; };

/**
 * W7-1 (2026-12-03): Beschriftung eines Datensatzes mit Objektwert im Ausnahmeweg — Person, Tag und Inhalt statt der internen
 * Kennung (Wachbuch „wb-…|Tag“, Bereitschaft „Person|Tag“, Rotation „rot-…“), damit die Leitung den Datensatz der antragstellenden
 * Person erkennt. Sachdaten mit Namen wie bisher; ohne Lesbares die Kennung. Nur Anzeige: ausgewählt wird weiter nach Kennung.
 * @param {any} m @param {{ feld: string, schluessel: string, wert: any }} x
 * @param {(m: any, id: any) => string} nameVon @param {(iso: string) => string} datum
 */
export function datensatzObjektText(m, x, nameVon, datum) {
  const w = x && istObjekt(x.wert) ? x.wert : {};
  if (w.name || w.titel) return String(w.name || w.titel);
  const tag = (iso) => (typeof iso === "string" && iso ? datum(iso) || iso : "");
  if (x.feld === "wachbuch" && typeof w.datum === "string") {
    const wer = nameVon(m, w.vonId) || "unbekannt";
    const was = [WACHBUCH_ART_TEXT[w.art] || "Eintrag", nameIn(m && m.objekte, w.objektId)].filter(Boolean).join(" ");
    return `${wer}, ${tag(w.datum)}${w.uhrzeit ? `, ${w.uhrzeit}` : ""}: ${was}${typeof w.text === "string" && w.text ? ` – ${kurz(w.text)}` : ""}`;
  }
  if (x.feld === "bereitschaft") {
    const [pid, t] = String(x.schluessel).split("|");
    const stufe = nameIn(m && m.bereitschaftStufen, w.stufe) || "Bereitschaft";
    return `${nameVon(m, pid) || pid}${t ? `, ${tag(t)}` : ""}: ${stufe}${w.beginn && w.ende ? ` ${w.beginn}–${w.ende}` : ""}`;
  }
  if (x.feld === "rotationen" && w.personId !== undefined) {
    const einheit = nameIn(m && m.einheiten, w.einheitId);
    return `${nameVon(m, w.personId) || String(w.personId)}: ${ROTATION_ART_TEXT[w.art] || "Rotation"}${einheit ? ` ${einheit}` : ""}`
      + `${w.von ? `, ${tag(w.von)}${w.bis ? `–${tag(w.bis)}` : ""}` : ""}`;
  }
  if (x.feld === "tourenPlan" || x.feld === "revierPlan" || x.feld === "wellenPlan" || x.feld === "wechselPlan") {
    const [pid, t] = String(x.schluessel).split("|");
    const wer = nameVon(m, pid) || pid;
    const kopf = `${wer}${t ? `, ${tag(t)}` : ""}`;
    const roh = x ? x.wert : null;
    if (x.feld === "tourenPlan") {
      if (typeof roh === "string") return `${kopf}: Tour ${nameIn(m && m.touren, roh) || roh}`;
      if (Array.isArray(roh)) {
        const teile = roh.map((a) => (istObjekt(a) ? `${nameIn(m && m.touren, a.tour) || a.tour}${a.von && a.bis ? ` ${a.von}–${a.bis}` : ""}` : String(a)));
        return `${kopf}: Touren ${teile.join("; ") || "—"}`;
      }
    }
    if (x.feld === "revierPlan") {
      if (typeof roh === "string") return `${kopf}: Revier ${nameIn(m && m.reviere, roh) || roh}`;
      if (Array.isArray(roh)) {
        const teile = roh.map((a) => (istObjekt(a) ? `${nameIn(m && m.reviere, a.revier) || a.revier}${a.von && a.bis ? ` ${a.von}–${a.bis}` : ""}` : String(a)));
        return `${kopf}: Reviere ${teile.join("; ") || "—"}`;
      }
    }
    if (x.feld === "wellenPlan") {
      const eintragText = (a) => {
        if (!istObjekt(a)) return String(a);
        const ber = (Array.isArray(m && m.lagerbereiche) ? m.lagerbereiche : []).find((b) => istObjekt(b) && String(b.id) === String(a.bereich));
        const bName = ber && ber.name ? ber.name : a.bereich;
        const wName = ber && Array.isArray(ber.wellen) ? (nameIn(ber.wellen, a.welle) || a.welle) : a.welle;
        return `${bName || "?"} / ${wName || "?"}`;
      };
      if (istObjekt(roh)) return `${kopf}: Welle ${eintragText(roh)}`;
      if (Array.isArray(roh)) return `${kopf}: Wellen ${roh.map(eintragText).join("; ") || "—"}`;
    }
    if (x.feld === "wechselPlan") {
      if (typeof roh === "string") return `${kopf}: Wechselgruppe ${nameIn(m && m.wechselgruppen, roh) || roh}`;
      if (istObjekt(roh) && roh.gruppe) {
        const gName = nameIn(m && m.wechselgruppen, roh.gruppe) || roh.gruppe;
        return `${kopf}: Wechselgruppe ${gName}${roh.phase !== undefined ? ` (Phase ${roh.phase})` : ""}`;
      }
    }
    return kopf;
  }
  return String(x.schluessel);
}

/** Der Anfangsstand des Formulars. */
export const leeresFormular = () => ({ art: "loeschung", grund: "art17", aktenzeichen: "", auswahl: {}, neu: {} });

/**
 * Die Datensätze der Datenfelder eines Moduls: { feld, schluessel, wert, berichtigbar, roh? }.
 * Objektfelder nach Schlüssel, Listen nach id. Berichtigen lässt sich ein Wert aus Text oder Zahl
 * (Personenfelder); Datensätze als Objekt nur löschen (Sachfelder tragen keinen Personenbezug).
 * Felder mit Textform (TEXTFORMEN, etwa Postenwechsel): `wert` ist die Textform zur Anzeige, `roh` der gespeicherte
 * Wert; berichtigbar nur, wenn die Textform ihn eindeutig wiedergibt (zurückgelesen gleich), sonst nur löschbar.
 * @param {any} m @param {any} mod
 */
export function eintraegeListe(m, mod) {
  const aus = [];
  for (const feld of (mod && Array.isArray(mod.datenfelder) ? mod.datenfelder : [])) {
    const w = m ? m[feld] : undefined;
    if (Array.isArray(w)) {
      for (const x of w) if (istObjekt(x) && (typeof x.id === "string" || typeof x.id === "number"))
        aus.push({ feld, schluessel: String(x.id), wert: x, berichtigbar: false });
    } else if (istObjekt(w)) {
      const tf = textformVon(mod, feld);
      for (const [k, v] of Object.entries(w)) {
        if (!tf) { aus.push({ feld, schluessel: k, wert: v, berichtigbar: primitiv(v) }); continue; }
        const t = tf.zeigen(v);
        const zurueck = t === null ? null : tf.lesen(t);
        aus.push({ feld, schluessel: k, wert: t === null ? v : t, roh: v, berichtigbar: zurueck !== null && tf.gleich(zurueck, v) });
      }
    }
  }
  return aus;
}

/**
 * Baut aus dem Formular die Angabe und die Änderung.
 * @param {any} m Betrieb (Sicht der Leitung)
 * @param {any} mod Modul
 * @param {{ art: string, grund: string, aktenzeichen?: string, auswahl: Record<string, Record<string, boolean>>,
 *   neu?: Record<string, Record<string, string>> }} f
 * @returns {{ fehler: string } | { fehler?: undefined, ausnahme: any, aendern: (m: any) => any, erkennt: (m: any) => boolean, anzahl: number }}
 */
export function ausnahmeAngabe(m, mod, f) {
  if (!mod || !modulVon(mod.id, [mod])) return { fehler: "Modul unbekannt." };
  if (!["loeschung", "berichtigung"].includes(f.art)) return { fehler: "Art wählen: Löschung oder Berichtigung." };
  if (!Object.prototype.hasOwnProperty.call(AUSNAHME_GRUND_ARTEN, f.grund) || !AUSNAHME_GRUND_ARTEN[f.grund].includes(f.art))
    return { fehler: "Grund wählen, der zur Art passt." };
  const az = String(f.aktenzeichen || "").trim();
  if (az && !AKTENZEICHEN_MUSTER.test(az))
    return { fehler: "Aktenzeichen: nur Ziffernfolge, ggf. mit 2 bis 5 Großbuchstaben vorweg (z. B. DS-2026-014), höchstens 20 Zeichen — keine Namen." };
  const alle = eintraegeListe(m, mod);
  /** @type {Record<string, string[]>} */
  const eintraege = {};
  /** @type {Record<string, Record<string, any>>} */
  const neuWerte = {};
  for (const x of alle) {
    if (!(f.auswahl && f.auswahl[x.feld] && f.auswahl[x.feld][x.schluessel])) continue;
    if (f.art === "berichtigung") {
      if (!x.berichtigbar) return { fehler: "Dieser Datensatz lässt sich hier nur löschen." };
      const eingabe = f.neu && f.neu[x.feld] ? f.neu[x.feld][x.schluessel] : undefined;
      const t = typeof eingabe === "string" ? eingabe.trim() : "";
      const tf = textformVon(mod, x.feld);
      const bisher = hat(x, "roh") ? x.roh : x.wert;
      const wert = tf ? (t ? tf.lesen(t) : null) : (typeof bisher === "number" ? Number(t.replace(",", ".")) : t);
      if (!t || (typeof wert === "number" && !Number.isFinite(wert))) return { fehler: "Für jeden ausgewählten Datensatz den berichtigten Wert eintragen." };
      if (tf && wert === null) return { fehler: `Der berichtigte Wert ist nicht lesbar. ${tf.hinweis}` };
      if (tf ? tf.gleich(wert, bisher) : wert === bisher) return { fehler: "Der berichtigte Wert ist gleich dem bisherigen." };
      /* Dritter Review F6: dasselbe Wertschema wie der Server (Registry, berichtigungsWerte). */
      const pruefer = istObjekt(mod.berichtigungsWerte) ? mod.berichtigungsWerte[x.feld] : undefined;
      if (typeof pruefer !== "function") return { fehler: "Dieser Datensatz lässt sich hier nur löschen." };
      let zulaessig = false;
      try { zulaessig = pruefer(wert, m) === true; } catch { zulaessig = false; }
      if (!zulaessig) return { fehler: "Der berichtigte Wert ist für dieses Modul nicht zulässig (etwa ein unbekannter Posten)." };
      (neuWerte[x.feld] = neuWerte[x.feld] || {})[x.schluessel] = wert;
    }
    (eintraege[x.feld] = eintraege[x.feld] || []).push(x.schluessel);
  }
  const anzahl = Object.values(eintraege).reduce((s, l) => s + l.length, 0);
  if (!anzahl) return { fehler: "Mindestens einen Datensatz auswählen." };
  const ausnahme = { modul: mod.id, art: f.art, grund: f.grund, ...(az ? { aktenzeichen: az } : {}), eintraege };
  const aendern = (b) => {
    const aus = { ...b };
    for (const [feld, schl] of Object.entries(eintraege)) {
      const w = b[feld];
      const menge = new Set(schl);
      if (Array.isArray(w)) aus[feld] = w.filter((x) => !(istObjekt(x) && menge.has(String(x.id))));
      else if (istObjekt(w)) {
        const n = { ...w };
        for (const k of schl) { if (f.art === "loeschung") delete n[k]; else n[k] = JSON.parse(json(neuWerte[feld][k])); }
        aus[feld] = n;
      }
    }
    return aus;
  };
  /* Erkennt den Stand, der die Änderung enthält — erst dann geht die Angabe mit. */
  const erkennt = (b) => !!b && Object.entries(eintraege).every(([feld, schl]) => {
    const w = b[feld];
    return schl.every((k) => {
      if (Array.isArray(w)) return !w.some((x) => istObjekt(x) && String(x.id) === k);
      if (!istObjekt(w)) return f.art === "loeschung";
      return f.art === "loeschung" ? !Object.prototype.hasOwnProperty.call(w, k) : hat(w, k) && json(w[k]) === json(neuWerte[feld][k]);
    });
  });
  return { ausnahme, aendern, erkennt, anzahl };
}

/**
 * Hängt die einmalige Angabe an den Betrieb im zu schreibenden Bestand, wenn dieser die Änderung
 * enthält (erkennt). Liefert den Bestand und ob die Angabe verbraucht ist.
 * @param {any} bestand
 * @param {{ mandantId: any, angabe: any, erkennt: (m: any) => boolean } | null} einmalig
 */
export function mitEinmaligerAngabe(bestand, einmalig) {
  if (!einmalig || !bestand || !Array.isArray(bestand.mandanten)) return { bestand, verbraucht: false };
  const i = bestand.mandanten.findIndex((m) => m && m.id === einmalig.mandantId);
  if (i < 0 || !einmalig.erkennt(bestand.mandanten[i])) return { bestand, verbraucht: false };
  const mandanten = bestand.mandanten.slice();
  mandanten[i] = { ...mandanten[i], moduldatenAusnahme: einmalig.angabe };
  return { bestand: { ...bestand, mandanten }, verbraucht: true };
}

/**
 * W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): die Datensätze, die sich als Nachtrag nach Art. 16 berichtigen lassen — Module, die nur
 * lesbar sind (ausgeschaltet), und ihre Personenfelder mit Wertschema. Für die Karte src/komponenten/modul-berichtigung.jsx.
 * @param {any} m @param {readonly any[]} [liste]
 */
export function berichtigbareDatensaetze(m, liste = BRANCHENMODULE) {
  const aus = [];
  for (const mod of liste) {
    const felder = berichtigbareFelder(mod);
    if (!felder.length || !modulNurLesen(m, mod.id, liste)) continue;
    for (const x of eintraegeListe(m, mod)) if (felder.includes(x.feld) && x.berichtigbar) aus.push({ mod, ...x });
  }
  return aus;
}
