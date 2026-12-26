/* W219: Vorlauf für lokale Prüfläufe (`node --import`). server.mjs bindet ohne CENTRIC_LAUSCHADRESSE an 0.0.0.0
   (Containerbetrieb; ältere Stände immer); in einem Prüflauf auf dem Arbeitsrechner soll er nur auf 127.0.0.1 lauschen. Kein Produktcode, nicht im Bild verwendet. */
import net from "node:net";

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function nurLokal(...a) {
  if (a[1] === "0.0.0.0") a[1] = "127.0.0.1";
  return listen.apply(this, a);
};
