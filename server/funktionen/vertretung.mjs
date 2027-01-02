import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { bestandLesenStreng } from "../lib/bestand.mjs";
import { wirksameRolle } from "../lib/rechte.mjs";
import { createHash } from "node:crypto";
import { rollenSitzungOhneFaktor, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { einladungRechtePruefen, frischeBestaetigung, _neuerCode } from "../lib/einladungen.mjs";
import { kontoLesenStreng, kontoSchreiben, kontoAendern, alleKontenStreng } from "../lib/konten.mjs";
import { abloesebuchWirksam } from "../lib/zweifaktor.mjs";
import { gesperrtesKonto } from "../lib/widerrufbuch.mjs";
import { ablageSchluessel } from "../lib/codes.mjs";
import { stelleDerKennung } from "../lib/erstbefuellung.mjs";
import { vertretungswegAn } from "../lib/kontowiederherstellung-zugang.mjs";
import { VERTRETUNG_ROLLE, FREIGABE_ROLLE } from "../lib/kontowiederherstellung.mjs";
import { benennungAnlegen, benennungWidersprechen, benennungLesen, benennungRueckrufVormerken, benennungGegenzeichnen,
  rueckrufwegHinterlegen, rueckrufwegBestaetigen, rueckrufwegLesen,
  benennungenListe } from "../lib/kontowiederherstellung-vertretung.mjs";

/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG — WEGE (Schalter CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG, Vorgabe aus: 404)

     POST /api/vertretung/benennen      Leitung (roles.assign) mit frischer Bestätigung (wie Einladungen):
                                        { bestaetigung } → { id, zugangscode, wirksamFruehestens }
                                        Legt einen Zugangscode der Rolle `freigabe` (ohne Person, nur Verlustweg) und
                                        die Benennung an. Nur, wenn für den Betrieb ein hinterlegter, von einer zweiten
                                        Person bestätigter Rückrufweg zu einer anderen Person als der Leitung besteht
                                        (lib/kontowiederherstellung-vertretung.mjs); sonst 409 `kein-rueckrufweg`.
     POST /api/vertretung/bestaetigen   immer 409 `rueckruf-erforderlich` (Betreiberentscheidung 03.12.2026 abends):
                                        Ein Bestätigungscode an die Vertragsadresse genügt nicht mehr. Wirksam wird eine
                                        Benennung nur nach einem protokollierten, verifizierten Rückruf (Betreiber
                                        vermerkt, Leitung zeichnet gegen — Nr. 1, Wege unten).
     POST /api/vertretung/widersprechen Leitung (roles.assign): { id? } → { ok, widersprochen } — ohne id alle des Betriebs
     POST /api/vertretung/liste         Leitung (roles.assign), nur lesend: → { ok, benennungen: [{ id, stand, benannt,
                                        wirksamFruehestens, widersprochen, vonMir }] } — nur der eigene Betrieb nach seiner
                                        Kennung (nie nach der Stelle); kein Code, keine Personenkennung, kein Rückrufweg.

   Betreiberentscheidung 04.12.2026 Nr. 1 (verbindlich, W46):
     POST /api/vertretung/rueckrufweg-hinterlegen  Betreiber, frischer Code aus der App: { bestand, mandantId, bezug,
                                        person, zweifaktor } → { id }. Aus den Vertragsunterlagen; keine Nummer.
     POST /api/vertretung/rueckrufweg-bestaetigen  Leitung des Betriebs (wirksame Rolle Leitung), frische Bestätigung:
                                        { id, bestaetigung } — unabhängige Bestätigung; geeignet erst nach der Karenz.
     POST /api/vertretung/rueckruf-vermerken  Betreiber, frischer Code aus der App: { id, rueckrufweg, zweifaktor } —
                                        der verifizierte Rückruf zur Benennung; wirkt erst mit der Gegenzeichnung.
     POST /api/vertretung/gegenzeichnen Leitung des Betriebs, nicht die benennende, frische Bestätigung: { id, bestaetigung }
   Betreiber heißt hier: Sitzung der Rolle `betreiber`, eingerichteter Faktor, frischer Code aus der App (sechs Ziffern;
   weder eine junge Anmeldung noch ein Wiederherstellungscode genügt) UND genau ein nutzbarer Betreibercode in der Ablage
   (sonst 409 `mehrere-betreiber`: kein zweiter Betreiberzugang). Alle Wege nur mit wirksamem Ablösebuch (Z10):
   Schalter aus → 404 wie der ganze Weg, Buch nicht prüfbar → 503.

   Der Betreiber benennt nicht, widerspricht nicht, bestätigt keinen Rückrufweg, zeichnet nicht gegen und sieht keinen Code. Fachlogik:
   lib/kontowiederherstellung-vertretung.mjs; Zählregel und Wartefristen im Kern (lib/kontowiederherstellung.mjs).
   Protokolliert werden Kennung der Benennung und Ereignis, nie Code oder Kontaktdaten.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const RUMPF_MAX = 4096;
const KEIN_RUECKRUFWEG = "Für diesen Betrieb ist kein unabhängig bestätigter Rückrufweg zu einer anderen berechtigten Person "
  + "hinterlegt. Ohne ihn lässt sich keine Vertretung bestätigen, deshalb ist keine Benennung möglich.";
const RUECKRUF_ERFORDERLICH = "Eine Vertretung wird nur nach einem verifizierten Rückruf über einen vorab hinterlegten Kontaktweg "
  + "wirksam. Ein Bestätigungscode genügt nicht.";
const nichtLesbar = () => antwort({ fehler: "Der Betrieb lässt sich gerade nicht lesen. Bitte später erneut versuchen." }, 503);

async function rumpfLesen(req) {
  let text;
  try { text = await req.text(); } catch {
    return { antwort: antwort({ fehler: "Die Anfrage konnte nicht vollständig gelesen werden." }, 400) };
  }
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  try {
    const daten = JSON.parse(text || "{}");
    if (!daten || typeof daten !== "object" || Array.isArray(daten))
      return { antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    if (zuTief(daten)) return { antwort: antwort(zuTiefRumpf(), 400) };
    return { daten };
  } catch {
    return { antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) };
  }
}

/** Sitzung der Leitung (wie funktionen/einladung.mjs, leitungSitzung) und die Rechteprüfung roles.assign. */
async function leitung(req, ablage, art, bremsArt = "schreiben") {
  const s = (await arbeitssitzungLesen(req, { store: ablage })).sitzung;
  if (!s) return { antwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
  /* BE-E7b: Löschbuch-Freigabe des Raums vor dem Lesen (Schalter aus: null). `betreiber()` unten hat keinen Raum. */
  const tor = await sitzungsRaumTor(ablage, s);
  if (tor) return { antwort: tor };
  const k = kennung(req, s);
  const b = await bremse(bremsArt, kennungPerson(s));
  if (!b.frei) { await protokoll("vertretung", k, "gebremst", b.grund); return { antwort: zuVielAntwort(b.wartet) }; }
  let gelesen;
  try { gelesen = s.rolle === "betreiber" ? null : await bestandLesenStreng(ablage, s.bestand); }
  catch { await protokoll("vertretung", k, "fehler", "Bestand nicht lesbar"); return { antwort: nichtLesbar() }; }
  const bestand = gelesen && gelesen.bestand;
  if (s.rolle !== "betreiber" && rollenSitzungOhneFaktor(s, wirksameRolle(s, bestand))) {
    await sitzungBeenden(merkmalAus(req));
    await protokoll("zweifaktor", k, "abgewiesen", `Pflicht: Sitzung ohne zweiten Faktor beendet (${art})`);
    return { antwort: antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
      zweifaktor: "neu-anmelden" }, 401) };
  }
  const v = einladungRechtePruefen(s, bestand);
  const wer = { rolle: s.rolle, person: s.person, mandantId: s.mandantId };
  if (!v.ok) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: ${v.grund}`, wer);
    return { antwort: antwort({ fehler: "Eine Vertretung benennt oder widerspricht nur die Organisationsleitung." }, v.status) };
  }
  return { s, k, bestand, m: v.m, wer };
}

/** Die pseudonyme Kennung des Betreibers in Vermerken (kein Code, kein Schlüssel im Klartext). */
const betreiberKennung = (konto) => `betreiber:${createHash("sha256").update(`e7w-betreiber|${konto}`).digest("hex").slice(0, 24)}`;
/** Nutzbare Betreibercodes (nicht gesperrt, nicht umgeschlüsselt, nicht abgelaufen). Ein Lesefehler wirft. */
const laeuftAbVorbei = (wert, ms) => {
  if (!wert) return false;
  const s = String(wert);
  const abMs = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T23:59:59.999Z`) : Date.parse(s);
  return !Number.isFinite(abMs) || abMs < ms;
};
async function betreiberZugaenge(ablage, ms) {
  return Object.values(await alleKontenStreng(ablage)).filter((e) => e && typeof e === "object" && e.rolle === "betreiber"
    && !e.gesperrt && !(typeof e.ersetztDurch === "string" && e.ersetztDurch)
    && !laeuftAbVorbei(e.laeuftAb, ms)).length;
}
/**
 * Nr. 1: der einzige personengebundene Betreiber mit frischem zweitem Faktor. Immer ein Code aus der App (sechs
 * Ziffern) — ohne eingerichteten Faktor kein Ja, auch ohne Pflicht (fail-closed).
 */
async function betreiber(req, ablage, art, rumpf) {
  const s = (await arbeitssitzungLesen(req, { store: ablage })).sitzung;
  if (!s) return { antwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
  const k = kennung(req, s);
  const b = await bremse("schreiben", kennungPerson(s));
  if (!b.frei) { await protokoll("vertretung", k, "gebremst", b.grund); return { antwort: zuVielAntwort(b.wartet) }; }
  if (s.rolle !== "betreiber"
    || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: nur Betreiber`);
    return { antwort: antwort({ fehler: "Nur für den Betreiber." }, 403) };
  }
  const code = typeof rumpf.zweifaktor === "string" ? rumpf.zweifaktor.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: ohne frischen Code aus der App`);
    return { antwort: antwort({ fehler: "Dafür ist ein frischer Code aus der App nötig.", zweifaktor: "erforderlich" }, 401) };
  }
  const f = await betreiberFaktorFrisch({ store: ablage, k, sitzung: s, code });
  if (f.antwort) return { antwort: f.antwort };
  if (f.aktiv !== true) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: Betreiber ohne zweiten Faktor`);
    return { antwort: antwort({ fehler: "Dafür ist ein eingerichteter zweiter Faktor nötig.", zweifaktor: "einrichten" }, 403) };
  }
  if ((await betreiberZugaenge(ablage, Date.now())) !== 1) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: mehr als ein nutzbarer Betreiberzugang`);
    return { antwort: antwort({ fehler: "Es gibt mehr als einen nutzbaren Betreiberzugang. Der Rückruf wird nur vom einzigen, "
      + "personengebundenen Betreiberzugang vermerkt.", vertretung: "mehrere-betreiber" }, 409) };
  }
  return { s, k, von: betreiberKennung(String(s.konto || "")) };
}
/** Leitung mit wirksamer Rolle Leitung (nicht nur roles.assign) und frischer Bestätigung — für Nr. 1. */
async function leitungFrisch(req, ablage, art, rumpf) {
  const l = await leitung(req, ablage, art);
  if ("antwort" in l) return l;
  const { s, k, bestand, wer } = l;
  if (wirksameRolle(s, bestand) !== FREIGABE_ROLLE || s.person === null || s.person === undefined || s.person === "") {
    await protokoll("vertretung", k, "abgewiesen", `${art}: keine Leitung mit Person`, wer);
    return { antwort: antwort({ fehler: "Das tut nur eine Leitung dieses Betriebs." }, 403) };
  }
  const f = await frischeBestaetigung(ablage, { sitzung: s, bestaetigung: rumpf.bestaetigung, k });
  if (!f.ok) {
    await protokoll("vertretung", k, "abgewiesen", `${art}: ${f.grund}`, wer);
    return { antwort: antwort({ fehler: f.fehler, ...("bestaetigung" in f ? { bestaetigung: f.bestaetigung } : {}) }, f.status) };
  }
  return l;
}
const UNBEKANNT_BENENNUNG = () => antwort({ fehler: "Diese Benennung ist nicht bekannt.", vertretung: "unbekannt" }, 404);
const UNBEKANNT_WEG = () => antwort({ fehler: "Dieser Rückrufweg ist nicht bekannt.", vertretung: "unbekannt" }, 404);
/** Absagen der Bibliothek nach außen (ohne Personendaten). */
function absage(grund) {
  if (grund === "unbekannt") return UNBEKANNT_BENENNUNG();
  if (grund === "epoche") return antwort({ fehler: "Gerade nicht möglich. Bitte später erneut versuchen." }, 503);
  if (grund === "selbst") return antwort({ fehler: "Gegenzeichnen darf nur eine andere berechtigte Person als die benennende "
    + "Leitung und die angerufene Person.", vertretung: "selbst" }, 403);
  /** @type {Record<string, string>} */
  const texte = { "kein-vermerk": "Der Betreiber hat noch keinen verifizierten Rückruf vermerkt.",
    "kein-rueckrufweg": "Dieser Rückrufweg ist für diese Benennung nicht geeignet (vor der Benennung, nach der Karenz, "
      + "unabhängig bestätigt, nicht von der benennenden Leitung).",
    frist: "Der Rückruf ist nur innerhalb von 72 Stunden ab der Benennung möglich.",
    stand: "Für diese Benennung oder diesen Weg ist das nicht mehr möglich (widersprochen, widerrufen oder schon vermerkt)." };
  return antwort({ fehler: texte[grund] || "Das ist so nicht möglich.", vertretung: grund }, 409);
}

export default async (req) => {
  const pfad = new URL(req.url).pathname;
  if (!vertretungswegAn()) return antwort({ fehler: "Unbekannter Weg." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const r = await rumpfLesen(req);
  if (r.antwort) return r.antwort;
  const rumpf = r.daten;
  const ablage = store();
  /* Z10: nur mit wirksamem Ablösebuch — nicht gebunden wie aus (404), nicht prüfbar 503. */
  let buch;
  try { buch = await abloesebuchWirksam(ablage); } catch { buch = "buch"; }
  if (buch === "aus") return antwort({ fehler: "Unbekannter Weg." }, 404);
  if (buch !== "ok") return antwort({ fehler: "Gerade nicht prüfbar. Bitte später erneut versuchen." }, 503);
  try {
    if (pfad === "/api/vertretung/rueckrufweg-hinterlegen") {
      const be = await betreiber(req, ablage, "rueckrufweg-hinterlegen", rumpf);
      if ("antwort" in be) return be.antwort;
      const raum = typeof rumpf.bestand === "string" && /^[a-z0-9][a-z0-9_-]{2,79}$/i.test(rumpf.bestand) ? rumpf.bestand : null;
      const qaRaumH = qaBetreiberRaum(be.s);
      if (qaRaumH && raum && raum !== qaRaumH) {
        await protokoll("vertretung", be.k, "abgewiesen", "QA-Raum-Bindung: Rückrufweg verweigert");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      let gelesen = null;
      try { gelesen = raum ? await bestandLesenStreng(ablage, raum) : null; } catch { return nichtLesbar(); }
      const ms = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : [];
      const betrieb = ms.findIndex((m) => m && typeof rumpf.mandantId === "string" && m.id === rumpf.mandantId);
      if (!raum || betrieb < 0) return antwort({ fehler: "Dieser Betrieb ist nicht bekannt." }, 404);
      const h = await rueckrufwegHinterlegen(ablage, { raum, mandantId: rumpf.mandantId, betrieb, art: "telefon",
        bezug: rumpf.bezug, person: rumpf.person, von: be.von });
      if (!h.ok) {
        if (h.grund === "epoche") return absage("epoche");
        return antwort({ fehler: "Bezug (wie ein Aktenzeichen) und pseudonyme Kennung der Person angeben, keine Nummer.",
          vertretung: h.grund }, 400);
      }
      await protokoll("vertretung", be.k, "warnung", `Rückrufweg hinterlegt · ${h.id} · wartet auf Bestätigung durch den Betrieb`);
      return antwort({ ok: true, id: h.id });
    }

    if (pfad === "/api/vertretung/rueckrufweg-bestaetigen") {
      const l = await leitungFrisch(req, ablage, "rueckrufweg-bestaetigen", rumpf);
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      const w = await rueckrufwegLesen(ablage, rumpf.id);
      /* W246: allein Raum und Betriebskennung; ob der Betrieb seither entfernt war, prüft die Bibliothek. */
      if (!w || w.raum !== s.bestand || !m.id || w.mandantId !== m.id)
        return UNBEKANNT_WEG();
      const b = await rueckrufwegBestaetigen(ablage, { id: w.id, von: String(s.person) });
      if (!b.ok) { await protokoll("vertretung", k, "abgewiesen", `rueckrufweg-bestaetigen: ${b.grund}`, wer); return absage(b.grund); }
      await protokoll("vertretung", k, "warnung", `Rückrufweg bestätigt · ${w.id}`, wer);
      return antwort({ ok: true, id: w.id });
    }

    if (pfad === "/api/vertretung/rueckruf-vermerken") {
      const be = await betreiber(req, ablage, "rueckruf-vermerken", rumpf);
      if ("antwort" in be) return be.antwort;
      const qaRaumV = qaBetreiberRaum(be.s);
      if (qaRaumV) {
        const benV = await benennungLesen(ablage, rumpf.id);
        if (!benV || benV.raum !== qaRaumV) {
          await protokoll("vertretung", be.k, "abgewiesen", "QA-Raum-Bindung: Rückrufvermerk verweigert");
          return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
        }
      }
      const v = await benennungRueckrufVormerken(ablage, { id: rumpf.id, rueckrufweg: rumpf.rueckrufweg, von: be.von });
      if (!v.ok) { await protokoll("vertretung", be.k, "abgewiesen", `rueckruf-vermerken: ${v.grund}`); return absage(v.grund); }
      await protokoll("vertretung", be.k, "warnung", `Rückruf vom Betreiber vermerkt · ${v.id} · wartet auf Gegenzeichnung`);
      return antwort({ ok: true, id: v.id, hinweis: "Wirksam erst mit der Gegenzeichnung durch eine andere Leitung des Betriebs." });
    }

    if (pfad === "/api/vertretung/gegenzeichnen") {
      const l = await leitungFrisch(req, ablage, "gegenzeichnen", rumpf);
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      const b = await benennungLesen(ablage, rumpf.id);
      if (!b || b.raum !== s.bestand || !m.id || b.mandantId !== m.id)
        return UNBEKANNT_BENENNUNG();
      const g = await benennungGegenzeichnen(ablage, { id: b.id, von: String(s.person) });
      if (!g.ok) { await protokoll("vertretung", k, "abgewiesen", `gegenzeichnen: ${g.grund}`, wer); return absage(g.grund); }
      await protokoll("vertretung", k, "warnung", `Rückruf gegengezeichnet · ${g.id}`, wer);
      return antwort({ ok: true, id: g.id, wirksamFruehestens: new Date(g.wirksamFruehestensMs).toISOString() });
    }

    if (pfad === "/api/vertretung/benennen") {
      const l = await leitung(req, ablage, "benennen");
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      /* Review W46 (MITTEL): benennen nur mit wirksamer Rolle Leitung UND Person (wie leitungFrisch) — nicht die
         Altrolle Kunde, kein Erstleitungscode ohne Person; sonst greifen die Ausschlüsse über `von` nicht. */
      if (wirksameRolle(s, bestand) !== FREIGABE_ROLLE || s.person === null || s.person === undefined || s.person === "") {
        await protokoll("vertretung", k, "abgewiesen", "benennen: keine Leitung mit Person", wer);
        return antwort({ fehler: "Eine Vertretung benennt nur eine Leitung dieses Betriebs mit eigener Person." }, 403);
      }
      const bz = await bremse("einladung", k);
      if (!bz.frei) { await protokoll("vertretung", k, "gebremst", bz.grund); return zuVielAntwort(bz.wartet); }
      const f = await frischeBestaetigung(ablage, { sitzung: s, bestaetigung: rumpf.bestaetigung, k });
      if (!f.ok) {
        await protokoll("vertretung", k, "abgewiesen", `benennen: ${f.grund}`, wer);
        return antwort({ fehler: f.fehler, ...("bestaetigung" in f ? { bestaetigung: f.bestaetigung } : {}) }, f.status);
      }
      const betrieb = bestand.mandanten.indexOf(m);
      let code = null;
      for (let i = 0; i < 5 && !code; i += 1) {
        const c = _neuerCode();
        if (!(await kontoLesenStreng(ablage, ablageSchluessel(c)))) code = c;
      }
      if (!code) return antwort({ fehler: "Der Zugang ließ sich gerade nicht anlegen. Bitte erneut versuchen." }, 503);
      const schluessel = ablageSchluessel(code);
      const b = await benennungAnlegen(ablage, { raum: s.bestand, mandantId: m.id, betrieb, kennung: schluessel,
        von: String(s.person) });
      if (!b.ok) {
        if (b.grund === "epoche") return antwort({ fehler: "Gerade nicht möglich. Bitte später erneut versuchen." }, 503);
        await protokoll("vertretung", k, "abgewiesen", `benennen: ${b.grund}`, wer);
        if (b.grund === "kein-rueckrufweg")
          return antwort({ fehler: KEIN_RUECKRUFWEG, vertretung: "kein-rueckrufweg" }, 409);
        return antwort({ fehler: "Es sind bereits zwei Vertretungen benannt. Erst einer widersprechen, dann neu benennen.",
          vertretung: "hoechstzahl" }, 409);
      }
      try {
        await kontoSchreiben(ablage, schluessel, { name: m.name || s.bestand, bestand: s.bestand, rolle: VERTRETUNG_ROLLE,
          person: null, betrieb, mandantId: m.id, demo: false, gruppe: null, hinweis: null,
          angelegt: new Date().toISOString(), vertretung: b.id });
      } catch {
        await benennungWidersprechen(ablage, { raum: s.bestand, mandantId: m.id, betrieb, id: b.id, von: "anlegen-gescheitert" })
          .catch(() => {});
        await protokoll("vertretung", k, "fehler", `benennen: Zugang nicht angelegt · ${b.id}`, wer);
        return antwort({ fehler: "Der Zugang ließ sich gerade nicht anlegen. Bitte erneut versuchen." }, 503);
      }
      await protokoll("vertretung", k, "warnung", `benannt · ${b.id} · wartet auf verifizierten Rückruf`, wer);
      return antwort({ ok: true, id: b.id, zugangscode: code, wirksamFruehestens: new Date(b.wirksamFruehestensMs).toISOString(),
        hinweis: "Der Zugangscode erscheint genau einmal; bitte der Vertretung persönlich übergeben. Sie richtet damit sofort "
          + "ihren zweiten Faktor ein. Wirksam wird die Benennung erst nach einem verifizierten Rückruf über einen vorab "
          + "hinterlegten Kontaktweg zu einer anderen berechtigten Person (innerhalb von 72 Stunden) und frühestens 72 Stunden "
          + "nach der Benennung. Bis dahin kann jede Leitung widersprechen." });
    }

    if (pfad === "/api/vertretung/bestaetigen") {
      /* Betreiberentscheidung 03.12.2026 abends: kein Bestätigungscode mehr — fail-closed, ohne etwas zu lesen. */
      await protokoll("vertretung", kennung(req, null), "abgewiesen", "bestaetigen: nur per verifiziertem Rückruf");
      return antwort({ fehler: RUECKRUF_ERFORDERLICH, vertretung: "rueckruf-erforderlich" }, 409);
    }

    if (pfad === "/api/vertretung/liste") {
      const l = await leitung(req, ablage, "liste", "lesen");
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      /* Der Betrieb muss im Raum genau einmal mit seiner Kennung stehen; sonst ist nichts zuzuordnen (fail-closed). */
      if (stelleDerKennung(bestand, m.id) === null) {
        await protokoll("vertretung", k, "abgewiesen", "liste: betrieb nicht eindeutig", wer);
        return antwort({ fehler: "Dieser Zugang ist keinem Betrieb eindeutig zugeordnet." }, 403);
      }
      let benennungen;
      try { benennungen = await benennungenListe(ablage, { raum: s.bestand, bestand, mandantId: m.id, person: s.person }); }
      catch { await protokoll("vertretung", k, "fehler", "liste: nicht lesbar", wer); return nichtLesbar(); }
      return antwort({ ok: true, benennungen });
    }

    if (pfad === "/api/vertretung/widersprechen") {
      const l = await leitung(req, ablage, "widersprechen");
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, m, wer } = l;
      const id = typeof rumpf.id === "string" && rumpf.id ? rumpf.id : null;
      const e = await benennungWidersprechen(ablage, { raum: s.bestand, mandantId: m.id, betrieb: bestand.mandanten.indexOf(m),
        id, von: String(s.person ?? k) });
      /* L2 (Review E7-W): Der Zugangscode der widersprochenen Vertretung wird gesperrt (wie jede andere Sperre:
         `gesperrt` am Konto, frisch unter der Kontosperre) — er richtet keinen Faktor mehr ein und gibt nicht frei.
         Nur Codes der Rolle `freigabe` zu genau dieser Benennung. Scheitert das Sperren, bleibt der Widerspruch
         (die Benennung zählt nie mehr); die Antwort sagt es (503), ein erneuter Widerspruch holt es nach (gesperrtSoll
         enthält auch früher widersprochene Benennungen). */
      let offen = 0;
      for (const kennungV of e.gesperrtSoll) {
        try {
          await kontoAendern(ablage, kennungV, (alt) => (alt && alt.rolle === VERTRETUNG_ROLLE && !alt.gesperrt
            ? gesperrtesKonto(alt, "vertretung-widerspruch") : undefined));
        } catch { offen += 1; }
      }
      await protokoll("vertretung", k, offen ? "fehler" : "warnung",
        `widersprochen · ${e.widersprochen}${id ? ` · ${id}` : " · alle"}${offen ? ` · ${offen} Zugang nicht gesperrt` : ""}`, wer);
      if (offen) return antwort({ fehler: "Widersprochen, aber der Zugang der Vertretung ließ sich gerade nicht sperren. "
        + "Bitte erneut widersprechen.", widersprochen: e.widersprochen }, 503);
      return antwort({ ok: true, widersprochen: e.widersprochen });
    }
    return antwort({ fehler: "Unbekannter Weg." }, 404);
  } catch {
    return antwort({ fehler: "Interner Fehler." }, 500);
  }
};

export const config = { path: ["/api/vertretung/benennen", "/api/vertretung/bestaetigen", "/api/vertretung/widersprechen",
  "/api/vertretung/rueckrufweg-hinterlegen", "/api/vertretung/rueckrufweg-bestaetigen", "/api/vertretung/rueckruf-vermerken",
  "/api/vertretung/gegenzeichnen", "/api/vertretung/liste"],
  aktiv: () => vertretungswegAn(),
  lesegrenze: true,
};
