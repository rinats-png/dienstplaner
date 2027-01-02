/* Telefonmessung (390 x 844): Messfunktionen, die IN der Seite laufen (page.evaluate), und die Auswertung der Funde.
   Gemessen wird je Ansicht (e2e/telefon-messung.spec.mjs):
     seite       Seite scrollt waagerecht (documentElement.scrollWidth > clientWidth);
     ausserhalb  bedienbare Elemente oder Überschriften ragen über den Rand des Fensters (außer in einer Bildlauffläche);
     ziel        Bedienelemente kleiner als 24 x 24 CSS-px (WCAG 2.2, 2.5.8), außer Fließtextlinks und mit Abstand (Ausnahme „Abstand“:
                 ein Kreis von 24 px um die Mitte trifft kein anderes Ziel);
     abgeschnitten  Text, den ein Behälter mit overflow hidden ohne Auslassungspunkte beschneidet;
     gekuerzt    Text, der mit Auslassungspunkten oder Zeilenbegrenzung gekürzt wird, ohne dass der volle Wortlaut als title oder
                 aria-label erreichbar ist (der Mensch kann ihn sonst nirgends lesen);
     verdeckt    das unterste bedienbare Element liegt nach dem Bildlauf unter der festen Reiterleiste.
   Reine Auswertung (zielGroesseBewerten) ohne Browser: pruefungen/telefon-messung.test.js. */

/** WCAG 2.5.8: Mindestgröße eines Ziels in CSS-px. */
export const ZIEL_MIN = 24;

/** Breite und Höhe der Telefonmessung (Gerät der Aufgabe: Telefon, 390 px). */
export const TELEFON_BREITE = Object.freeze({ w: 390, h: 844 });

/**
 * Rein: Welche der gemessenen Ziele verletzen 2.5.8? Jedes Ziel { name, x, y, b, h, fliesstext }.
 * Ein zu kleines Ziel ist erlaubt, wenn es ein Link im Fließtext ist (Ausnahme „inline“) oder wenn ein Kreis mit Durchmesser
 * ZIEL_MIN um seine Mitte weder ein anderes Ziel noch den Kreis eines anderen zu kleinen Ziels schneidet (Ausnahme „Abstand“).
 * @param {{name:string,x:number,y:number,b:number,h:number,fliesstext?:boolean}[]} ziele
 * @returns {string[]}
 */
export function zielGroesseBewerten(ziele) {
  const klein = ziele.filter((z) => (z.b < ZIEL_MIN || z.h < ZIEL_MIN) && !z.fliesstext);
  const r = ZIEL_MIN / 2;
  const mitte = (z) => [z.x + z.b / 2, z.y + z.h / 2];
  const kreisTrifftRechteck = (z, o) => {
    const [cx, cy] = mitte(z);
    const nx = Math.max(o.x, Math.min(cx, o.x + o.b)), ny = Math.max(o.y, Math.min(cy, o.y + o.h));
    return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
  };
  const verstoesse = [];
  for (const z of klein) {
    const [cx, cy] = mitte(z);
    const nachbar = ziele.some((o) => o !== z && (kreisTrifftRechteck(z, o)
      || ((o.b < ZIEL_MIN || o.h < ZIEL_MIN) && !o.fliesstext && (() => { const [ox, oy] = mitte(o); return (ox - cx) ** 2 + (oy - cy) ** 2 < ZIEL_MIN * ZIEL_MIN; })())));
    if (nachbar) verstoesse.push(`${z.name} (${Math.round(z.b)}×${Math.round(z.h)} px)`);
  }
  return verstoesse;
}

/** Läuft IN der Seite. Liefert { seite, ausserhalb, ziele (roh), abgeschnitten }. */
export function telefonMessen() {
  const breite = document.documentElement.clientWidth;
  const sichtbar = (e) => {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1) return false;               // nur für Bildschirmleser (.nurLeser)
    return r.width > 0 && r.height > 0;
  };
  const inBildlauf = (e) => {
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if ((o === "auto" || o === "scroll" || o === "hidden" || o === "clip") && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  const name = (e) => {
    const t = (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 30);
    return `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` „${t}“` : ""}`;
  };
  /* Ist die Seite hinter einem offenen Blatt (aria-modal) verdeckt? Dann zählt nur das Blatt. */
  const blatt = document.querySelector('[role="dialog"][aria-modal="true"]');
  const imBlatt = (e) => !blatt || blatt.contains(e);

  const ausserhalb = [];
  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], h1, h2, h3")) {
    if (!sichtbar(e) || !imBlatt(e)) continue;
    const r = e.getBoundingClientRect();
    if ((r.right > breite + 1 || r.left < -1) && !inBildlauf(e)) ausserhalb.push(`${name(e)} (${Math.round(r.left)}…${Math.round(r.right)} von ${breite})`);
  }

  const ziele = [];
  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio]")) {
    if (!sichtbar(e) || !imBlatt(e)) continue;
    if (e.disabled || e.getAttribute("aria-disabled") === "true") continue;
    if (e.matches(".sprung")) continue;                            // Sprunglink: nur bei Fokus sichtbar
    const cs = getComputedStyle(e);
    /* Beschriftete Eingaben: Ziel ist das Feld selbst; ein unsichtbares Feld hinter einer Schaltfläche (Schalter) zählt über die Schaltfläche. */
    const r = e.getBoundingClientRect();
    if (e.matches("input[type=checkbox], input[type=radio]") && (Number(cs.opacity) === 0 || r.width <= 1)) continue;
    const fliesstext = e.tagName === "A" && cs.display === "inline" && !!e.closest("p, li, span, small, div") && (() => {
      const eltern = e.parentElement; if (!eltern) return false;
      const rest = (eltern.textContent || "").replace(e.textContent || "", "").trim();
      return rest.length > 3;                                       // Link steht in einem Satz
    })();
    /* Kästchen und Auswahlpunkt mit Beschriftung: Die Beschriftung schaltet mit; als Ziel gilt die Fläche beider (WCAG 2.5.8, Understanding). */
    let f = { x: r.left, y: r.top, b: r.width, h: r.height };
    if (e.matches("input[type=checkbox], input[type=radio]") && e.labels && e.labels.length) {
      const l = e.labels[0].getBoundingClientRect();
      const x0 = Math.min(r.left, l.left), y0 = Math.min(r.top, l.top);
      f = { x: x0, y: y0, b: Math.max(r.right, l.right) - x0, h: Math.max(r.bottom, l.bottom) - y0 };
    }
    ziele.push({ name: name(e), ...f, fliesstext });
  }

  const abgeschnitten = [];
  for (const e of document.querySelectorAll("button, a[href], h1, h2, h3, .karte, .btn, [role=button], [role=tab], .m-tabs *, .th-held *, .ssub, b, small, span, p, label")) {
    if (!sichtbar(e) || !imBlatt(e)) continue;
    const cs = getComputedStyle(e);
    const klemmt = cs.overflowX === "hidden" || cs.overflowX === "clip";
    if (klemmt && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== "ellipsis" && e.clientWidth > 0
      && (e.textContent || "").trim() && !e.matches(".nurLeser")) abgeschnitten.push(`${name(e)} (Inhalt ${e.scrollWidth} > Box ${e.clientWidth})`);
  }
  const gekuerzt = [];
  for (const e of document.querySelectorAll("main *, [role=dialog] *")) {
    if (!sichtbar(e) || !imBlatt(e) || e.children.length > 0) continue;
    const cs = getComputedStyle(e);
    const zeilen = cs.webkitLineClamp && cs.webkitLineClamp !== "none";
    const text = (e.textContent || "").trim();
    if (!text) continue;
    const ellipse = cs.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1;
    const geklemmt = zeilen && e.scrollHeight > e.clientHeight + 1;
    if ((ellipse || geklemmt) && !e.title && !e.getAttribute("aria-label") && !e.closest("[title], [aria-label]")) gekuerzt.push(`${name(e)} (${ellipse ? `Breite ${e.scrollWidth} > ${e.clientWidth}` : `Höhe ${e.scrollHeight} > ${e.clientHeight}`})`);
  }
  let verdeckt = null;
  const leiste = document.querySelector(".m-tabs");
  if (leiste && !blatt) {
    const oben = leiste.getBoundingClientRect().top;
    const unterstes = [...document.querySelectorAll("main button, main a[href], main input, main select, main [role=button]")].filter((e) => sichtbar(e) && !e.closest(".m-tabs"))
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
    if (unterstes) {
      unterstes.scrollIntoView({ block: "end" });
      window.scrollTo(0, document.documentElement.scrollHeight);
      const r = unterstes.getBoundingClientRect();
      if (r.bottom > leiste.getBoundingClientRect().top + 1) verdeckt = `${name(unterstes)} endet bei ${Math.round(r.bottom)} px, Reiterleiste beginnt bei ${Math.round(leiste.getBoundingClientRect().top)} px (vorher ${Math.round(oben)})`;
      window.scrollTo(0, 0);
    }
  }
  return { gekuerzt, verdeckt, seite: { scrollWidth: document.documentElement.scrollWidth, clientWidth: breite }, ausserhalb, ziele, abgeschnitten };
}
