/* ==========================================================================
   CRYSTAL 1.5 — Hybrid-WebGL-Glasrenderer (Grundmodul, Variante B)

   Selbstenthaltene ESM-Rekonstruktion des Lichtbrechungs-, Dispersions- und
   Aurora-Shaders ohne externe Abhängigkeiten, ohne Netzwerkabrufe und ohne
   Mikrofon-/Video-Code.

   Architekturgarantien:
   - Genau 1 gemeinsam genutzter WebGL-Kontext (nie 1 pro Karte).
   - Bedarfsgerechtes Rendering: kein dauerhafter requestAnimationFrame-Lauf,
     kein setInterval/setTimeout-Poll. Gerendert wird nur bei dirty-Zustand
     (Größe, Material, Thema, Flächenliste, Interaktion, Sichtbarkeitswechsel).
   - Automatische Pause bei document.hidden und außerhalb des Viewports
     (IntersectionObserver).
   - Automatische Barrierefreiheits-Abschaltung:
       css-opak -> feldmodus, prefers-contrast: more,
                   prefers-reduced-transparency: reduce, forced-colors, print
       css-glas -> prefers-reduced-motion: reduce, html.weniger-bewegung,
                   fehlendes/verlorenes WebGL, Kontext-/Flächenlimit erreicht
   - Sauberes dispose() mit vollständiger Freigabe aller GPU-Ressourcen und
     robustes Handling von webglcontextlost / webglcontextrestored.
   ========================================================================== */

export const GLAS_MAX_KONTEXTE = 1;
export const GLAS_MAX_FLAECHEN = 16;
export const GLAS_MIN_FLAECHEN = 2;
export const GLAS_MAX_DPR = 1.5;

export const GLAS_STUFEN = Object.freeze(["dezent", "standard", "intensiv"]);
export const GLAS_THEMEN = Object.freeze(["hell", "dunkel"]);

/** Standard-Basisparameter des Originalshaders je Materialstufe (abgeglichen an Crystal 1.5 cards.css / crystal.css). */
const STUFEN_PROFILE = Object.freeze({
  dezent: Object.freeze({
    depthFaktor: 0.42,
    domeFaktor: 0.08,
    frost: 0.24,
    chroma: 0.002,
    ior: 1.35,
    tintAlpha: 0.04,
    pullFaktor: 0.0,
    pressScale: 1.0,
    shadow: 0.18,
    glow: 0.0,
    sheen: 0.14,
    dim: 0.0,
    cssBlurPx: 12,
    cssSaturate: 1.2,
    cssOpacityHell: 0.88,
    cssOpacityDunkel: 0.84,
  }),
  standard: Object.freeze({
    depthFaktor: 0.65,
    domeFaktor: 0.14,
    frost: 0.08,
    chroma: 0.004,
    ior: 1.41,
    tintAlpha: 0.025,
    pullFaktor: 0.0,
    pressScale: 1.0,
    shadow: 0.28,
    glow: 0.0,
    sheen: 0.28,
    dim: 0.0,
    cssBlurPx: 19,
    cssSaturate: 1.5,
    cssOpacityHell: 0.72,
    cssOpacityDunkel: 0.64,
  }),
  intensiv: Object.freeze({
    depthFaktor: 1.05,
    domeFaktor: 0.28,
    frost: 0.02,
    chroma: 0.009,
    ior: 1.48,
    tintAlpha: 0.05,
    pullFaktor: 0.0,
    pressScale: 1.02,
    shadow: 0.38,
    glow: 0.0,
    sheen: 0.52,
    dim: 0.0,
    cssBlurPx: 28,
    cssSaturate: 1.9,
    cssOpacityHell: 0.54,
    cssOpacityDunkel: 0.48,
  }),
});

/** Farbpaletten für den prozeduralen Aurora-Hintergrund (Sunrise 1.5 Light & Midnight Amber Sky). */
export const GLAS_PALETTEN = Object.freeze({
  hell: Object.freeze({
    name: "Crystal 1.5 Light",
    base: Object.freeze([0.973, 0.918, 0.882]), // Soft Apricot Mitte (#f8eae1)
    colors: Object.freeze([
      Object.freeze([1.0, 0.976, 0.937]),   // warmes Licht oben links (#fff9ef)
      Object.freeze([0.937, 0.698, 0.561]), // Apricot-Streifen rechts (#efb28f)
      Object.freeze([0.859, 0.596, 0.463]), // warmes Terrakotta unten rechts (#db9876)
      Object.freeze([0.784, 0.839, 0.898]), // kühler Morgennebel links (#c8d6e5)
    ]),
    tintRgb: Object.freeze([1.0, 0.976, 0.945]),
    sheenFaktor: 0.62,
    cssHintergrund: "var(--v4-flaeche, #fffbf5)",
    cssKante: "var(--c15-licht, #fffdf5b3)", // CR12-073: abgeglichen mit V4_CRYSTAL.hell.licht
  }),
  dunkel: Object.freeze({
    name: "Midnight Amber",
    base: Object.freeze([0.02, 0.035, 0.063]),
    colors: Object.freeze([
      Object.freeze([0.15, 0.27, 0.39]), // Schieferblau oben Mitte (#274464)
      Object.freeze([0.13, 0.24, 0.37]), // Tiefblau rechts Mitte (#213d5f)
      Object.freeze([0.11, 0.21, 0.33]), // sanftes Blau links Mitte (#1c3553)
      Object.freeze([0.61, 0.33, 0.16]), // warmer Amber-Schein gezielt unten links (#9b5429)
    ]),
    tintRgb: Object.freeze([0.05, 0.08, 0.14]),
    sheenFaktor: 1.0,
    cssHintergrund: "var(--v4-flaeche, #101b2c)",
    cssKante: "var(--c15-licht, #d5e6ff24)", // CR12-073: abgeglichen mit V4_CRYSTAL.dunkel.licht
  }),
});

/** GLSL ES 1.00 Vertex-Shader (bildschirmfüllendes Einzeldreieck, nahtfrei). */
export const VERTEX_SHADER =
  "attribute vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }";

/** GLSL ES 1.00 Fragment-Shader: Aurora-Hintergrund (4-Feld fBM mit Höhenlinien) oder Textur. */
export const BACKDROP_FRAGMENT_SHADER = `precision highp float;
uniform vec2 u_size;
uniform float u_dpr;
uniform float u_mode;
uniform sampler2D u_image;
uniform vec4 u_crop;
uniform float u_time;
uniform vec3 u_colors[4];
uniform vec3 u_base;
uniform float u_dim;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p = p * 2.03 + 11.7;
    amplitude *= 0.5;
  }
  return value;
}

vec3 sunrise15(vec2 uv) {
  // Exact diagonal Soft Apricot gradient from referenz/app/sunrise15.js:
  // (0, 0.84) -> (1, 0.2): #c8d6e5 -> #f3e7e2 -> #f8eae1 -> #f3dacd -> #ffe3cc
  vec2 d = vec2(1.0, -0.64);
  float s = clamp(dot(uv - vec2(0.0, 0.84), d) / dot(d, d), 0.0, 1.0);
  vec3 g0 = vec3(0.7843, 0.8392, 0.8980); // #c8d6e5
  vec3 g1 = vec3(0.9529, 0.9059, 0.8863); // #f3e7e2
  vec3 g2 = vec3(0.9725, 0.9176, 0.8824); // #f8eae1
  vec3 g3 = vec3(0.9529, 0.8549, 0.8039); // #f3dacd
  vec3 g4 = vec3(1.0000, 0.8902, 0.8000); // #ffe3cc
  vec3 color = s < 0.25 ? mix(g0, g1, s * 4.0)
    : s < 0.50 ? mix(g1, g2, (s - 0.25) * 4.0)
    : s < 0.75 ? mix(g2, g3, (s - 0.50) * 4.0)
    : mix(g3, g4, (s - 0.75) * 4.0);
  // Four warm radial fields (#fff9ef, #efb28f, #db9876, #fff6ea)
  float r0 = clamp(1.0 - length(uv - vec2(0.28, 0.19)) / 0.35, 0.0, 1.0);
  float r1 = clamp(1.0 - length(uv - vec2(0.76, 0.29)) / 0.26, 0.0, 1.0);
  float r2 = clamp(1.0 - length(uv - vec2(0.90, 0.80)) / 0.42, 0.0, 1.0);
  float r3 = clamp(1.0 - length(uv - vec2(0.20, 0.83)) / 0.31, 0.0, 1.0);
  color = mix(color, vec3(1.0000, 0.9765, 0.9373), r0 * 0.77);
  color = mix(color, vec3(0.9373, 0.6980, 0.5608), r1 * 0.77);
  color = mix(color, vec3(0.8588, 0.5961, 0.4627), r2 * 0.77);
  color = mix(color, vec3(1.0000, 0.9647, 0.9176), r3 * 0.77);
  // Three calm wave ribbons with delicate white hairline
  vec3 wTop = vec3(0.9294, 0.6863, 0.5333);
  vec3 wMid = vec3(1.0000, 0.9216, 0.8549);
  vec3 wLow = vec3(1.0000, 0.9725, 0.9373);
  float offsets[3];
  offsets[0] = 0.0; offsets[1] = 0.16; offsets[2] = 0.68;
  for (int i = 0; i < 3; i++) {
    float yo = offsets[i];
    float waveY = 0.34 + yo + 0.14 * sin((uv.x + 0.08) * 3.14159 * 1.15) - 0.16 * uv.x;
    float fill = smoothstep(waveY - 0.002, waveY + 0.004, uv.y);
    float wt = clamp((uv.y - waveY) / 0.38, 0.0, 1.0);
    vec3 wCol = wt < 0.5 ? mix(wTop, wMid, wt * 2.0) : mix(wMid, wLow, (wt - 0.5) * 2.0);
    float wAlpha = mix(0.32, 0.12, wt);
    color = mix(color, wCol, fill * wAlpha);
    float rim = exp(-pow((uv.y - waveY) / 0.0028, 2.0));
    float rimA = smoothstep(0.25, 1.0, uv.x) * 0.58;
    color = mix(color, vec3(1.0), rim * rimA);
  }
  return color;
}

vec3 aurora(vec2 pixel) {
  vec2 uv = pixel / max(u_size, vec2(1.0));
  if (dot(u_base, vec3(0.2126, 0.7152, 0.0722)) > 0.5) {
    vec3 soft = sunrise15(uv);
    soft += (hash(pixel) - 0.5) * 0.004;
    return soft;
  }
  vec2 q = pixel / max(u_size.x, u_size.y) * 2.4;
  float t = u_time * 0.035;
  vec2 warp = vec2(fbm(q * 0.8 + vec2(t, -t * 0.6)), fbm(q * 0.8 + vec2(-t * 0.5, t) + 4.2));
  vec2 p = uv + (warp - 0.5) * 0.10;
  vec3 color = u_base;
  // Verankerte diagonale Komposition wie Original sunrise15 / midnightSky (Amber nur unten links)
  vec2 c0 = vec2(0.56 + 0.05 * sin(t), 0.06 + 0.04 * cos(t));
  vec2 c1 = vec2(0.86 + 0.05 * cos(t * 0.8), 0.60 + 0.05 * sin(t * 0.9));
  vec2 c2 = vec2(0.22 + 0.04 * sin(t * 0.7), 0.44 + 0.04 * cos(t * 0.6));
  vec2 c3 = vec2(0.08 + 0.03 * cos(t * 0.5), 0.96 - 0.02 * sin(t * 0.5));
  color = mix(color, u_colors[0], clamp(exp(-dot((p - c0) / vec2(0.52, 0.38), (p - c0) / vec2(0.52, 0.38))) * 0.88, 0.0, 1.0));
  color = mix(color, u_colors[1], clamp(exp(-dot((p - c1) / vec2(0.58, 0.34), (p - c1) / vec2(0.58, 0.34))) * 0.82, 0.0, 1.0));
  color = mix(color, u_colors[2], clamp(exp(-dot((p - c2) / vec2(0.48, 0.32), (p - c2) / vec2(0.48, 0.32))) * 0.62, 0.0, 1.0));
  color = mix(color, u_colors[3], clamp(exp(-dot((p - c3) / vec2(0.44, 0.30), (p - c3) / vec2(0.44, 0.30))) * 0.74, 0.0, 1.0));
  float flow = fbm(q * 0.45 + vec2(t * 0.35, -t * 0.25));
  float diagWash = smoothstep(0.15, 0.85, clamp(uv.x * 0.55 + (1.0 - uv.y) * 0.45 + (flow - 0.5) * 0.22, 0.0, 1.0));
  color = mix(color, mix(u_colors[0], u_base, 0.55), diagWash * 0.14);
  color += (hash(pixel + fract(u_time)) - 0.5) * 0.006;
  return color;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_size.y * u_dpr - gl_FragCoord.y) / u_dpr;
  vec2 uv = pixel / u_size;
  vec3 color;
  if (u_mode < 0.5) {
    color = texture2D(u_image, vec2(u_crop.z + uv.x * u_crop.x, 1.0 - (u_crop.w + uv.y * u_crop.y))).rgb;
  } else if (u_mode < 1.5) {
    color = aurora(pixel);
  } else {
    color = u_base;
  }
  gl_FragColor = vec4(color * (1.0 - u_dim), 1.0);
}
`;

/** GLSL ES 1.00 Fragment-Shader: linearer 5×5-Gauß-Weichzeichner (1/4-Auflösung). */
export const BLUR_FRAGMENT_SHADER = `precision highp float;
uniform sampler2D u_background;
uniform vec2 u_size;
uniform vec2 u_step;

vec3 sampleLinear(vec2 uv) {
  return pow(texture2D(u_background, clamp(uv, 0.001, 0.999)).rgb, vec3(2.2));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec3 color = vec3(0.0);
  float total = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 offset = vec2(float(x), float(y));
      float weight = exp(-dot(offset, offset) * 0.5);
      color += sampleLinear(uv + offset * u_step) * weight;
      total += weight;
    }
  }
  color /= total;
  gl_FragColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
}
`;

/** GLSL ES 1.00 Fragment-Shader: physikalisch motivierter Glas-Raymarcher (Brechung, Dispersion, Fresnel). */
export const GLASS_FRAGMENT_SHADER_BODY = `precision highp float;
uniform sampler2D u_scene;
uniform sampler2D u_frost;
uniform vec2 u_size;
uniform float u_dpr;
uniform int u_count;
uniform vec4 u_rect[MAX_PANES];
uniform vec4 u_look[MAX_PANES];
uniform vec4 u_tint[MAX_PANES];
uniform vec4 u_profile[MAX_PANES];
uniform vec4 u_lens[MAX_PANES];
uniform vec4 u_extra[MAX_PANES];
uniform vec2 u_light;
uniform vec2 u_pointer;
uniform mat3 u_rotation;
uniform mat3 u_inverse;
uniform float u_camera;
uniform float u_margin;
uniform float u_sheen;

const float BACKGROUND = -190.0;

vec4 R; vec4 L; vec4 T; vec4 P; vec4 N; vec4 X;
vec2 pointerLocal;

vec3 sceneColor(vec2 pixel, float frost) {
  vec2 uv = clamp(vec2(pixel.x / u_size.x, 1.0 - pixel.y / u_size.y), 0.001, 0.999);
  vec3 clear = pow(texture2D(u_scene, uv).rgb, vec3(2.2));
  vec3 blurred = pow(texture2D(u_frost, uv).rgb, vec3(2.2));
  return mix(clear, blurred, clamp(frost, 0.0, 1.0));
}

float box(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + radius;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
}

float cardBox(vec2 p, vec2 size, float radius, float shape) {
  if (shape > -0.5 || radius < 0.1) return box(p, size, radius);
  vec2 q = abs(p) - size + radius;
  if (min(q.x, q.y) <= 0.0) return max(q.x, q.y) - radius;
  vec2 unit = q / max(q.x, q.y);
  vec2 sq = unit * unit;
  float k = sqrt(sqrt(dot(sq, sq)));
  float norm = max(q.x, q.y) * k;
  vec2 v = unit / k;
  return (norm - radius) / max(0.8, length(v * v * v));
}

float outline(vec2 p) {
  float radius = min(L.x, min(R.z, R.w));
  float d = cardBox(p, R.zw, radius, X.w);
  vec2 toPointer = p - pointerLocal;
  return d - L.w * exp(-dot(toPointer, toPointer) / 1800.0);
}

vec3 field(vec2 p) {
  float d = outline(p);
  vec2 e = vec2(0.5, 0.0);
  vec2 n = vec2(outline(p + e.xy) - outline(p - e.xy), outline(p + e.yx) - outline(p - e.yx));
  return vec3(d, normalize(n + 1e-6));
}

vec4 solid(vec3 p) {
  vec3 boundary = field(p.xy);
  vec2 radius = max(R.zw, vec2(20.0));
  float dome = P.z * exp(-1.5 * dot(p.xy / radius, p.xy / radius));
  vec2 domeGradient = -3.0 * dome * p.xy / (radius * radius);
  float rounding = P.y;
  vec2 q = vec2(boundary.x + rounding, abs(p.z) - P.x - dome + rounding);
  vec2 outside = max(q, 0.0);
  float outsideLength = length(outside);
  vec2 weights = outsideLength > 0.0001 ? outside / outsideLength : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  float distance = min(max(q.x, q.y), 0.0) + outsideLength - rounding;
  vec3 gradient = weights.x * vec3(boundary.yz, 0.0) + weights.y * vec3(-domeGradient, sign(p.z));
  if (N.w > 0.02) {
    vec2 delta = p.xy - N.xy;
    vec2 lensQ = vec2(length(delta) - N.z + 8.0, abs(p.z - P.x - 5.0) - 2.0);
    vec2 lensOutside = max(lensQ, 0.0);
    float lensLength = length(lensOutside);
    vec2 lensWeights = lensLength > 0.0001 ? lensOutside / lensLength : (lensQ.x > lensQ.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
    float lensDistance = min(max(lensQ.x, lensQ.y), 0.0) + lensLength - 8.0;
    vec3 lensGradient = vec3(delta / max(length(delta), 0.001) * lensWeights.x, sign(p.z - P.x - 5.0) * lensWeights.y);
    float blend = clamp(0.5 + 0.5 * (distance - lensDistance) / 2.5, 0.0, 1.0) * N.w;
    distance = mix(distance, lensDistance, blend) - 2.5 * blend * (1.0 - blend);
    gradient = mix(gradient, lensGradient, blend);
  }
  return vec4(distance, gradient);
}

bool enterSolid(vec3 origin, vec3 direction, out vec3 hit) {
  vec3 bounds = vec3(R.zw + L.w + 6.0, P.x + P.z + 10.0);
  vec3 inverseRay = 1.0 / (direction + vec3(0.000001));
  vec3 a = (-bounds - origin) * inverseRay;
  vec3 b = (bounds - origin) * inverseRay;
  vec3 nearBox = min(a, b);
  vec3 farBox = max(a, b);
  float nearDistance = max(max(nearBox.x, nearBox.y), nearBox.z);
  float farDistance = min(min(farBox.x, farBox.y), farBox.z);
  float travel = max(0.0, nearDistance);
  if (farDistance < travel) return false;
  for (int i = 0; i < 56; i++) {
    hit = origin + direction * travel;
    float distance = solid(hit).x;
    if (distance < 0.12) return true;
    travel += max(0.06, distance * 0.74);
    if (travel > farDistance) break;
  }
  return false;
}

vec3 exitSolid(vec3 origin, vec3 direction, out float traveled) {
  float travel = 0.6;
  vec3 point = origin + direction * travel;
  float limit = 2.0 * (R.z + R.w) + 2.0 * P.x;
  for (int i = 0; i < 48; i++) {
    point = origin + direction * travel;
    float distance = -solid(point).x;
    if (i > 1 && distance < 0.12) break;
    travel += max(0.10, distance * 0.74);
    if (travel > limit) break;
  }
  traveled = travel;
  return point;
}

vec3 environment(vec3 direction, vec2 pixel) {
  vec2 reflectedPixel = u_size * 0.5 + direction.xy * u_size * 0.42;
  vec3 reflectedScene = sceneColor(reflectedPixel, 0.9);
  float softbox = exp(-pow((direction.x + 0.42) / 0.16, 2.0) - pow((direction.y + 0.58) / 0.28, 4.0));
  float fill = exp(-pow((direction.x - 0.7) / 0.10, 2.0) - pow(direction.y / 0.55, 4.0));
  return mix(reflectedScene, sceneColor(pixel, 0.65), 0.20) + vec3(0.96, 0.98, 1.0) * (softbox * 1.65 + fill * 0.32);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_size.y * u_dpr - gl_FragCoord.y) / u_dpr;
  vec3 base = sceneColor(pixel, 0.0);

  float nearest = 1e5;
  float shade = 0.0;
  for (int i = 0; i < MAX_PANES; i++) {
    if (i >= u_count) break;
    vec4 r = u_rect[i];
    float radius = min(u_look[i].x, min(r.z, r.w));
    vec2 local = pixel - r.xy;
    float d = cardBox(local, r.zw, radius, u_extra[i].w) - u_look[i].w;
    float lift = min(r.w, 40.0);
    float s = cardBox(local - vec2(2.0, lift * 0.22), r.zw, radius, u_extra[i].w);
    shade = max(shade, (1.0 - smoothstep(-lift * 0.3, lift * 0.8, s)) * u_extra[i].y);
    bool take = d < 2.0 || (nearest >= 2.0 && d < nearest && d < u_margin);
    if (take) {
      nearest = d;
      R = r;
      L = u_look[i];
      T = u_tint[i];
      P = u_profile[i];
      N = u_lens[i];
      X = u_extra[i];
    }
  }
  vec3 outside = base * (1.0 - shade * 0.10);
  if (nearest > u_margin || u_count == 0) {
    gl_FragColor = vec4(pow(outside, vec3(1.0 / 2.2)), 1.0);
    return;
  }

  vec2 local = pixel - R.xy;
  pointerLocal = u_pointer - R.xy;
  vec3 origin = u_inverse * vec3(0.0, 0.0, u_camera);
  vec3 viewRay = normalize(vec3(local, -u_camera));
  vec3 direction = u_inverse * viewRay;
  vec3 front;
  if (!enterSolid(origin, direction, front)) {
    float contact = (1.0 - smoothstep(0.0, 10.0, outline(local - vec2(1.5, 5.0)))) * 0.032;
    gl_FragColor = vec4(pow(outside * (1.0 - contact), vec3(1.0 / 2.2)), 1.0);
    return;
  }
  vec3 frontNormal = normalize(solid(front).yzw);
  float ior = P.w;
  vec3 inside = refract(direction, frontNormal, 1.0 / ior);
  float pathLength;
  vec3 rear = exitSolid(front, inside, pathLength);
  vec3 rearNormal = normalize(solid(rear).yzw);
  vec3 outgoing = refract(inside, -rearNormal, ior);
  if (dot(outgoing, outgoing) < 0.01) {
    inside = reflect(inside, rearNormal);
    float secondLength;
    rear = exitSolid(rear, inside, secondLength);
    pathLength += secondLength;
    rearNormal = normalize(solid(rear).yzw);
    outgoing = refract(inside, -rearNormal, ior);
    if (dot(outgoing, outgoing) < 0.01) outgoing = reflect(inside, rearNormal);
  }
  vec3 normal = normalize(u_rotation * frontNormal);
  vec3 worldRear = u_rotation * rear;
  vec3 worldOutgoing = normalize(u_rotation * outgoing);
  vec3 worldFront = u_rotation * front;
  vec3 reflected = environment(reflect(viewRay, normal), pixel);
  vec3 transmitted;
  float frost = L.y;
  if (worldOutgoing.z < -0.045) {
    float distance = (BACKGROUND - worldRear.z) / worldOutgoing.z;
    vec2 backgroundPoint = (worldRear.xy + worldOutgoing.xy * distance) * u_camera / (u_camera - BACKGROUND);
    vec2 rayPixel = R.xy + backgroundPoint;
    vec2 displacement = clamp(rayPixel - pixel, vec2(-180.0), vec2(180.0));
    float grazing = 1.0 - max(dot(normal, -viewRay), 0.0);
    float filtering = clamp(grazing * grazing * 1.6 + length(displacement) / 300.0 + frost, 0.02, 0.92);
    float chroma = L.z;
    vec3 red = sceneColor(pixel + displacement * (1.0 - chroma), filtering);
    vec3 green = sceneColor(pixel + displacement, filtering);
    vec3 blue = sceneColor(pixel + displacement * (1.0 + chroma), filtering);
    transmitted = vec3(red.r, green.g, blue.b);
  } else {
    transmitted = environment(worldOutgoing, pixel);
  }
  transmitted *= exp(-vec3(0.00032, 0.00015, 0.00007) * min(pathLength, 250.0));
  transmitted = mix(transmitted, pow(T.rgb, vec3(2.2)), T.a);

  float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  float fresnel = f0 + (1.0 - f0) * pow(1.0 - max(dot(normal, -viewRay), 0.0), 5.0);
  vec3 color = mix(transmitted, reflected, fresnel);
  vec3 toLight = normalize(vec3(u_light - R.xy - worldFront.xy, 500.0));
  vec3 halfVector = normalize(toLight - viewRay);
  color += vec3(0.97, 0.985, 1.0) * pow(max(dot(normal, halfVector), 0.0), 160.0) * (0.04 + X.z * 0.10);
  float facing = max(dot(normal, -viewRay), 0.0);
  vec2 nEdge = normalize(normal.xy + vec2(1e-5));
  float keyEdge = pow(max(dot(nEdge, normalize(vec2(-0.58, -0.81))), 0.0), 1.6);
  float fillEdge = pow(max(dot(nEdge, normalize(vec2(0.62, 0.78))), 0.0), 2.4);
  float rimMask = pow(1.0 - facing, 2.8);
  color += vec3(0.95, 0.98, 1.0) * u_sheen * rimMask * keyEdge * 0.42;
  color += vec3(1.0, 0.84, 0.68) * u_sheen * rimMask * fillEdge * 0.18;
  color += vec3(1.0, 0.98, 0.95) * u_sheen * pow(max(dot(normal, normalize(vec3(-0.25, -0.75, 0.6))), 0.0), 28.0) * 0.16;
  color *= 1.0 + X.z * 0.06;

  float coverage = u_margin > 2.5 ? 1.0 : clamp(0.5 - nearest * u_dpr, 0.0, 1.0);
  color = mix(outside, color, coverage);
  gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}
`;

/** Baut den Glas-Fragment-Shader mit GPU-abhängigem MAX_PANES-Limit. */
export function baueGlasFragmentShader(maxFlaechen = GLAS_MAX_FLAECHEN) {
  const limit = Math.max(GLAS_MIN_FLAECHEN, Math.min(GLAS_MAX_FLAECHEN, Math.floor(maxFlaechen) || GLAS_MAX_FLAECHEN));
  return `#define MAX_PANES ${limit}\n${GLASS_FRAGMENT_SHADER_BODY}`;
}

export const GLAS_SHADERS = Object.freeze({
  vertex: VERTEX_SHADER,
  backdrop: BACKDROP_FRAGMENT_SHADER,
  blur: BLUR_FRAGMENT_SHADER,
  glass: baueGlasFragmentShader(GLAS_MAX_FLAECHEN),
});

function klammern(wert, min, max) {
  return Math.min(max, Math.max(min, wert));
}

function endlicheZahl(wert, ersatz) {
  return typeof wert === "number" && Number.isFinite(wert) ? wert : ersatz;
}

/** Berechnet das maximale Flächenlimit aus den Fragment-Uniform-Vektoren der GPU. */
export function berechneMaxPanes(maxFragmentUniformVectors) {
  const anzahl = endlicheZahl(maxFragmentUniformVectors, 64);
  return Math.max(GLAS_MIN_FLAECHEN, Math.min(GLAS_MAX_FLAECHEN, Math.floor((anzahl - 16) / 6)));
}

/** Cover-Crop-Faktoren [scaleX, scaleY, offsetX, offsetY] für Hintergrundbilder/-canvases. */
export function berechneCoverCrop(viewBreite, viewHoehe, quelleBreite, quelleHoehe) {
  if (![viewBreite, viewHoehe, quelleBreite, quelleHoehe].every((v) => typeof v === "number" && Number.isFinite(v) && v > 0)) {
    throw new RangeError("Hintergrundmaße müssen endlich und positiv sein.");
  }
  const viewVerhaeltnis = viewBreite / viewHoehe;
  const quelleVerhaeltnis = quelleBreite / quelleHoehe;
  const scaleX = Math.min(1, viewVerhaeltnis / quelleVerhaeltnis);
  const scaleY = Math.min(1, quelleVerhaeltnis / viewVerhaeltnis);
  return [scaleX, scaleY, (1 - scaleX) / 2, (1 - scaleY) / 2];
}

/** Normalisiert Materialstufe auf "dezent" | "standard" | "intensiv". */
export function normalisiereStufe(stufe) {
  return GLAS_STUFEN.includes(stufe) ? stufe : "standard";
}

/** Normalisiert Thema auf "hell" | "dunkel". */
export function normalisiereThema(thema) {
  return GLAS_THEMEN.includes(thema) ? thema : "hell";
}

/**
 * Rechnet Materialstufe + Thema + optionale Flächenmaße in deterministische
 * Shader-Parameter und die zugehörige Aurora-Palette um.
 */
export function berechneMaterialParameter({
  stufe = "standard",
  thema = "hell",
  halfWidth = 160,
  halfHeight = 80,
  radius = 20,
  continuous = true,
  overrides = null,
} = {}) {
  const s = normalisiereStufe(stufe);
  const t = normalisiereThema(thema);
  const profil = STUFEN_PROFILE[s];
  const palette = GLAS_PALETTEN[t];
  const hw = Math.max(1, endlicheZahl(halfWidth, 160));
  const hh = Math.max(1, endlicheZahl(halfHeight, 80));
  const klein = Math.min(hw, hh);
  const basisTiefe = Math.min(44, Math.max(klein * 0.36, Math.min(klein * 0.7, 14))) * profil.depthFaktor;
  const ov = overrides && typeof overrides === "object" ? overrides : {};

  const ior = klammern(endlicheZahl(ov.ior, profil.ior), 1.05, 2.4);
  const frost = klammern(endlicheZahl(ov.frost, profil.frost), 0, 1);
  const chroma = klammern(endlicheZahl(ov.chroma, profil.chroma), 0, 0.1);
  const depth = klammern(endlicheZahl(ov.depth, basisTiefe), 1, 132);
  const dome = klammern(endlicheZahl(ov.dome, depth * profil.domeFaktor), 0, 120);
  const rounding = klammern(endlicheZahl(ov.rounding, Math.min(depth * 0.73, klein * 0.9)), 0, klein);
  const pull = klammern(endlicheZahl(ov.pull, Math.min(9, klein * profil.pullFaktor)), 0, 40);
  const press = klammern(endlicheZahl(ov.press, profil.pressScale), 0.8, 1.3);
  const shadow = klammern(endlicheZahl(ov.shadow, profil.shadow), 0, 1);
  const glow = klammern(endlicheZahl(ov.glow, profil.glow), 0, 2);
  const sheen = klammern(endlicheZahl(ov.sheen, profil.sheen * palette.sheenFaktor), 0, 1);
  const tintAlpha = klammern(endlicheZahl(ov.tintAlpha, profil.tintAlpha), 0, 1);

  return {
    stufe: s,
    thema: t,
    radius: klammern(endlicheZahl(radius, 20), 0, klein),
    depth,
    rounding,
    dome,
    frost,
    chroma,
    ior,
    pull,
    press,
    shadow,
    glow,
    sheen,
    dim: klammern(endlicheZahl(ov.dim, profil.dim), 0, 0.9),
    shape: continuous ? -1 : 0,
    tint: [palette.tintRgb[0], palette.tintRgb[1], palette.tintRgb[2], tintAlpha],
    auroraBase: [...palette.base],
    auroraColors: palette.colors.map((c) => [...c]),
    css: {
      blurPx: profil.cssBlurPx,
      saturate: profil.cssSaturate,
      opacity: t === "dunkel" ? profil.cssOpacityDunkel : profil.cssOpacityHell,
      hintergrund: palette.cssHintergrund,
      kante: palette.cssKante,
    },
  };
}

/** Erzeugt ein CSS-Rückfallobjekt für "css-glas" oder "css-opak". */
export function erzeugeCssFallbackStil(fallback = "css-glas", { stufe = "standard", thema = "hell" } = {}) {
  const param = berechneMaterialParameter({ stufe, thema });
  if (fallback === "css-opak") {
    return {
      modus: "css-opak",
      backgroundColor: param.css.hintergrund,
      borderColor: "var(--v4-line-stark, currentColor)",
      backdropFilter: "none",
      WebkitBackdropFilter: "none",
      boxShadow: "none",
    };
  }
  return {
    modus: "css-glas",
    backgroundColor: param.css.hintergrund,
    borderColor: param.css.kante,
    backdropFilter: `blur(${param.css.blurPx}px) saturate(${param.css.saturate})`,
    WebkitBackdropFilter: `blur(${param.css.blurPx}px) saturate(${param.css.saturate})`,
    opacity: param.css.opacity,
  };
}

const A11Y_MEDIEN = Object.freeze({
  farbenErzwungen: "(forced-colors: active)",
  kontrastMehr: "(prefers-contrast: more)",
  transparenzReduziert: "(prefers-reduced-transparency: reduce)",
  bewegungReduziert: "(prefers-reduced-motion: reduce)",
  druck: "print",
});

/**
 * Reine Entscheidungslogik für den Renderer-Modus und die A11y-Abschaltung.
 * Rückgabe:
 *   { aktiv: true,  modus: "webgl",    fallback: null,       grund: null }
 *   { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: string }
 *   { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: string }
 */
export function a11yStatusErmitteln({
  feldmodus = false,
  kontrastMehr = false,
  transparenzReduziert = false,
  farbenErzwungen = false,
  druck = false,
  bewegungReduziert = false,
  wenigerBewegung = false,
  webglVerfuegbar = true,
  kontextVerloren = false,
  limitErreicht = false,
} = {}) {
  if (feldmodus) return { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "feldmodus" };
  if (farbenErzwungen) return { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "forced-colors" };
  if (kontrastMehr) return { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "prefers-contrast" };
  if (transparenzReduziert) return { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "prefers-reduced-transparency" };
  if (druck) return { aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "print" };
  if (bewegungReduziert) return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "prefers-reduced-motion" };
  if (wenigerBewegung) return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "weniger-bewegung" };
  if (kontextVerloren) return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "context-lost" };
  if (!webglVerfuegbar) return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "kein-webgl" };
  if (limitErreicht) return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "flaechenlimit" };
  return { aktiv: true, modus: "webgl", fallback: null, grund: null };
}

function liesA11yFlags(fenster, dokument, wurzel, optionen = {}) {
  const medium = (query) => {
    try {
      const m = fenster && typeof fenster.matchMedia === "function" ? fenster.matchMedia(query) : null;
      return !!(m && m.matches);
    } catch {
      return false;
    }
  };
  const domFeldmodus = !!(
    (wurzel && typeof wurzel.closest === "function" && wurzel.closest(".feldmodus")) ||
    (dokument && dokument.documentElement && dokument.documentElement.classList && dokument.documentElement.classList.contains("feldmodus"))
  );
  const domWenigerBewegung = !!(
    dokument && dokument.documentElement && dokument.documentElement.classList && dokument.documentElement.classList.contains("weniger-bewegung")
  );
  return {
    feldmodus: optionen.feldmodus ?? domFeldmodus,
    farbenErzwungen: optionen.farbenErzwungen ?? medium(A11Y_MEDIEN.farbenErzwungen),
    kontrastMehr: optionen.kontrastMehr ?? medium(A11Y_MEDIEN.kontrastMehr),
    transparenzReduziert: optionen.transparenzReduziert ?? medium(A11Y_MEDIEN.transparenzReduziert),
    druck: optionen.druck ?? medium(A11Y_MEDIEN.druck),
    bewegungReduziert: optionen.bewegungReduziert ?? medium(A11Y_MEDIEN.bewegungReduziert),
    wenigerBewegung: optionen.wenigerBewegung ?? domWenigerBewegung,
  };
}

function liesRendererName(gl) {
  let name = "";
  try {
    if (gl && typeof gl.getExtension === "function") {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg && typeof gl.getParameter === "function") {
        name = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
      }
    }
  } catch { /* ignore */ }
  if (!name) {
    try {
      if (gl && typeof gl.getParameter === "function") {
        name = String(gl.getParameter(gl.RENDERER ?? 0x1f01) || "");
      }
    } catch { /* ignore */ }
  }
  return name;
}

const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|software|microsoft basic render driver/i;

/** Erstellt den Low-Level-WebGL-Kern für genau einen Kontext (mit sauberer Freigabe). */
function erstelleGpuKern(canvas, { debug = false } = {}) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const noError = gl.NO_ERROR ?? 0;
  const rendererName = liesRendererName(gl);
  const istSoftware = SOFTWARE_RENDERER_RE.test(rendererName);
  if (typeof gl.clearColor === "function") gl.clearColor(0, 0, 0, 0);
  if (typeof gl.clear === "function") gl.clear(gl.COLOR_BUFFER_BIT ?? 0x4000);

  const shaders = [];
  const programs = [];
  const textures = [];

  function kompiliere(typ, quelle) {
    const shader = gl.createShader(typ);
    if (!shader) throw new Error("WebGL-Shader konnte nicht angelegt werden.");
    gl.shaderSource(shader, quelle);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`WebGL-Shader-Fehler: ${info}`);
    }
    shaders.push(shader);
    return shader;
  }

  function linke(fragmentQuelle) {
    const program = gl.createProgram();
    if (!program) throw new Error("WebGL-Programm konnte nicht angelegt werden.");
    gl.attachShader(program, kompiliere(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, kompiliere(gl.FRAGMENT_SHADER, fragmentQuelle));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`WebGL-Link-Fehler: ${gl.getProgramInfoLog(program)}`);
    }
    programs.push(program);
    return program;
  }

  function erzeugeTextur() {
    const tex = gl.createTexture();
    if (!tex) throw new Error("WebGL-Textur konnte nicht angelegt werden.");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 24, 40, 255]));
    textures.push(tex);
    return tex;
  }

  const maxPanes = berechneMaxPanes(Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)) || 64);
  const backdropProg = linke(BACKDROP_FRAGMENT_SHADER);
  const blurProg = linke(BLUR_FRAGMENT_SHADER);
  const glassProg = linke(baueGlasFragmentShader(maxPanes));
  const buffer = gl.createBuffer();
  const sourceTex = erzeugeTextur();
  const sceneTex = erzeugeTextur();
  const frostTex = erzeugeTextur();
  const sceneFbo = gl.createFramebuffer();
  const frostFbo = gl.createFramebuffer();
  if (!buffer || !sceneFbo || !frostFbo) {
    throw new Error("WebGL-Puffer konnten nicht angelegt werden.");
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const uniforms = (prog, namen) =>
    Object.fromEntries(namen.map((name) => [name, gl.getUniformLocation(prog, name)]));

  const uBackdrop = uniforms(backdropProg, [
    "u_size", "u_dpr", "u_mode", "u_image", "u_crop", "u_time", "u_colors[0]", "u_base", "u_dim",
  ]);
  const uBlur = uniforms(blurProg, ["u_background", "u_size", "u_step"]);
  const uGlass = uniforms(glassProg, [
    "u_scene", "u_frost", "u_size", "u_dpr", "u_count",
    "u_rect[0]", "u_look[0]", "u_tint[0]", "u_profile[0]", "u_lens[0]", "u_extra[0]",
    "u_light", "u_pointer", "u_rotation", "u_inverse", "u_camera", "u_margin", "u_sheen",
  ]);

  if (typeof gl.getError === "function") {
    const setupErr = gl.getError();
    if (setupErr !== noError) {
      shaders.forEach((s) => gl.deleteShader(s));
      programs.forEach((p) => gl.deleteProgram(p));
      textures.forEach((t) => gl.deleteTexture(t));
      gl.deleteFramebuffer(sceneFbo);
      gl.deleteFramebuffer(frostFbo);
      gl.deleteBuffer(buffer);
      throw new Error(`WebGL-Setup-Fehler: ${setupErr}`);
    }
  }

  const aRect = new Float32Array(maxPanes * 4);
  const aLook = new Float32Array(maxPanes * 4);
  const aTint = new Float32Array(maxPanes * 4);
  const aProfile = new Float32Array(maxPanes * 4);
  const aLens = new Float32Array(maxPanes * 4);
  const aExtra = new Float32Array(maxPanes * 4);

  let width = 1;
  let height = 1;
  let dpr = 1;
  let resized = false;
  let disposed = false;
  let sourceMode = 1;
  let sourceSize = { width: 1, height: 1 };
  let auroraColors = new Float32Array(12);
  let auroraBase = new Float32Array([0.94, 0.90, 0.86]);
  let dim = 0;

  function nutzeProgramm(prog) {
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const pos = gl.getAttribLocation(prog, "a_position");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  }

  function fboZuordnen(fbo, tex, breite, hoehe) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, breite, hoehe, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("WebGL-Framebuffer ist unvollständig.");
    }
  }

  function groesseSetzen(w, h, geraeteDpr = 1) {
    if (disposed) return false;
    if (typeof w !== "number" || typeof h !== "number" || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return false;
    }
    width = w;
    height = h;
    const maxDpr = istSoftware ? 1 : GLAS_MAX_DPR;
    dpr = Math.min(Math.max(1, endlicheZahl(geraeteDpr, 1)), maxDpr);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    fboZuordnen(sceneFbo, sceneTex, canvas.width, canvas.height);
    fboZuordnen(frostFbo, frostTex, Math.max(1, Math.ceil(canvas.width / 4)), Math.max(1, Math.ceil(canvas.height / 4)));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (typeof gl.clearColor === "function") gl.clearColor(0, 0, 0, 0);
    if (typeof gl.clear === "function") gl.clear(gl.COLOR_BUFFER_BIT ?? 0x4000);
    resized = true;
    return true;
  }

  function auroraSetzen(farben, grund, dimWert = 0) {
    const flach = Array.from({ length: 4 }, (_, i) => farben[i % farben.length]).flat();
    auroraColors = new Float32Array(flach);
    auroraBase = new Float32Array(grund);
    dim = klammern(endlicheZahl(dimWert, 0), 0, 0.9);
  }

  function quelleSetzen(bildOderCanvas, srcW = 1, srcH = 1) {
    if (disposed) return;
    if (!bildOderCanvas) {
      sourceMode = 1;
      return;
    }
    sourceMode = 0;
    sourceSize = { width: Math.max(1, srcW), height: Math.max(1, srcH) };
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bildOderCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  function hintergrundZeichnen(zeit = 0) {
    if (disposed || !resized) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    nutzeProgramm(backdropProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.uniform1i(uBackdrop.u_image, 0);
    gl.uniform2f(uBackdrop.u_size, width, height);
    gl.uniform1f(uBackdrop.u_dpr, dpr);
    gl.uniform1f(uBackdrop.u_mode, sourceMode);
    const crop = berechneCoverCrop(width, height, sourceSize.width, sourceSize.height);
    gl.uniform4f(uBackdrop.u_crop, crop[0], crop[1], crop[2], crop[3]);
    gl.uniform1f(uBackdrop.u_time, zeit);
    gl.uniform3fv(uBackdrop["u_colors[0]"], auroraColors);
    gl.uniform3fv(uBackdrop.u_base, auroraBase);
    gl.uniform1f(uBackdrop.u_dim, dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const blurW = Math.max(1, Math.ceil(canvas.width / 4));
    const blurH = Math.max(1, Math.ceil(canvas.height / 4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, frostFbo);
    gl.viewport(0, 0, blurW, blurH);
    nutzeProgramm(blurProg);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.uniform1i(uBlur.u_background, 0);
    gl.uniform2f(uBlur.u_size, blurW, blurH);
    gl.uniform2f(uBlur.u_step, (5 * dpr) / canvas.width, (5 * dpr) / canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function glasZeichnen(flaechen, licht, zeiger, optik = {}) {
    if (disposed || !resized || width <= 0 || height <= 0) return false;
    const anzahl = Math.min(maxPanes, flaechen.length);
    const snap = (v) => Math.round(v * dpr) / dpr;
    for (let i = 0; i < anzahl; i += 1) {
      const f = flaechen[i];
      aRect.set([snap(f.x), snap(f.y), snap(f.halfWidth), snap(f.halfHeight)], i * 4);
      aLook.set([f.radius, f.frost, f.chroma, f.pull], i * 4);
      aTint.set(f.tint, i * 4);
      aProfile.set([f.depth, f.rounding, f.dome, f.ior], i * 4);
      aLens.set(f.lens || [0, 0, 0, 0], i * 4);
      aExtra.set([f.glow || 0, f.shadow || 0, f.press || 0, f.shape ?? -1], i * 4);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (typeof gl.clearColor === "function") gl.clearColor(0, 0, 0, 0);
    if (typeof gl.clear === "function") gl.clear(gl.COLOR_BUFFER_BIT ?? 0x4000);
    nutzeProgramm(glassProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, frostTex);
    gl.uniform1i(uGlass.u_scene, 0);
    gl.uniform1i(uGlass.u_frost, 1);
    gl.uniform2f(uGlass.u_size, width, height);
    gl.uniform1f(uGlass.u_dpr, dpr);
    gl.uniform1i(uGlass.u_count, anzahl);
    gl.uniform4fv(uGlass["u_rect[0]"], aRect);
    gl.uniform4fv(uGlass["u_look[0]"], aLook);
    gl.uniform4fv(uGlass["u_tint[0]"], aTint);
    gl.uniform4fv(uGlass["u_profile[0]"], aProfile);
    gl.uniform4fv(uGlass["u_lens[0]"], aLens);
    gl.uniform4fv(uGlass["u_extra[0]"], aExtra);
    gl.uniform2f(uGlass.u_light, licht.x, licht.y);
    gl.uniform2f(uGlass.u_pointer, zeiger.x, zeiger.y);

    const tiltX = klammern(endlicheZahl(optik.tiltX, 0), -0.6, 0.6);
    const tiltY = klammern(endlicheZahl(optik.tiltY, 0), -0.6, 0.6);
    const camera = klammern(endlicheZahl(optik.camera, 780), 200, 5000);
    const cy = Math.cos(tiltY);
    const sy = Math.sin(tiltY);
    const cx = Math.cos(tiltX);
    const sx = Math.sin(tiltX);
    const rot = [cy, 0, -sy, sy * sx, cx, cy * sx, sy * cx, -sx, cy * cx];
    const inv = [rot[0], rot[3], rot[6], rot[1], rot[4], rot[7], rot[2], rot[5], rot[8]];
    gl.uniformMatrix3fv(uGlass.u_rotation, false, rot);
    gl.uniformMatrix3fv(uGlass.u_inverse, false, inv);
    gl.uniform1f(uGlass.u_camera, camera);
    gl.uniform1f(uGlass.u_sheen, klammern(endlicheZahl(optik.sheen, 0.4), 0, 1));

    const maxTilt = Math.max(Math.abs(tiltX), Math.abs(tiltY));
    let margin = 2;
    if (maxTilt > 5e-4) {
      let extra = 0;
      for (let i = 0; i < anzahl; i += 1) {
        const f = flaechen[i];
        const reachZ = f.depth + f.dome + 10;
        const reachXY = Math.max(f.halfWidth, f.halfHeight);
        const proj = (reachXY * Math.cos(maxTilt) * camera) / Math.max(camera * 0.15, camera - reachXY * Math.sin(maxTilt) - reachZ);
        extra = Math.max(extra, proj - reachXY + reachZ * Math.sin(maxTilt));
      }
      margin = extra + 6;
    }
    gl.uniform1f(uGlass.u_margin, margin);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    if (typeof gl.isContextLost === "function" && gl.isContextLost()) {
      return false;
    }
    if ((debug || optik.debug === true) && typeof gl.getError === "function") {
      return gl.getError() === noError;
    }
    return true;
  }

  function zerstoeren() {
    if (disposed) return;
    disposed = true;
    shaders.forEach((s) => gl.deleteShader(s));
    programs.forEach((p) => gl.deleteProgram(p));
    textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteFramebuffer(sceneFbo);
    gl.deleteFramebuffer(frostFbo);
    gl.deleteBuffer(buffer);
    const ext = gl.getExtension("WEBGL_lose_context");
    if (ext && typeof ext.loseContext === "function") ext.loseContext();
  }

  return {
    gl,
    maxPanes,
    rendererName,
    istSoftware,
    groesseSetzen,
    auroraSetzen,
    quelleSetzen,
    hintergrundZeichnen,
    glasZeichnen,
    zerstoeren,
    istZerstoert: () => disposed,
  };
}

/** Modulweiter Singleton-Zustand (garantiert maximal 1 aktiven WebGL-Kontext). */
let gemeinsamerHost = null;

function berechneInterneStatistik() {
  return {
    aktiveKontexte: gemeinsamerHost && gemeinsamerHost.kern && !gemeinsamerHost.kern.istZerstoert() ? 1 : 0,
    maxKontexte: GLAS_MAX_KONTEXTE,
    registrierteHandles: gemeinsamerHost ? gemeinsamerHost.handles.size : 0,
    registrierteFlaechen: gemeinsamerHost ? gemeinsamerHost.flaechen.size : 0,
    maxPanes: gemeinsamerHost && gemeinsamerHost.kern ? gemeinsamerHost.kern.maxPanes : 0,
    gerenderteFrames: gemeinsamerHost ? gemeinsamerHost.frames : 0,
    frameOk: !!(gemeinsamerHost && gemeinsamerHost.frameOk),
    geplanterFrame: !!(gemeinsamerHost && gemeinsamerHost.rafId),
  };
}

/** Gibt Laufzeitkennzahlen des gemeinsamen WebGL-Hosts zurück (für Tests/Diagnose). */
export function glasRendererStatistik() {
  return berechneInterneStatistik();
}

/** Setzt den gemeinsamen Host hart zurück (nur für Dispose-All oder isolierte Tests). */
export function glasRendererZuruecksetzen() {
  if (!gemeinsamerHost) return;
  const host = gemeinsamerHost;
  gemeinsamerHost = null;
  host.alleFreigeben();
}

/**
 * Erstellt einen Handle auf den genau EINEN gemeinsam genutzten WebGL-Glasrenderer.
 * Mehrfachaufrufe teilen sich denselben Kontext (GLAS_MAX_KONTEXTE === 1).
 *
 * Rückgabe-API für Phase 5:
 *   - status()                 -> aktueller Modus ("webgl" | "css-glas" | "css-opak") + Grund + fallback
 *   - flaecheRegistrieren(id, daten) -> "webgl" | "css-glas" | "css-opak"
 *   - flaecheEntfernen(id)
 *   - konfigurationSetzen({ stufe, thema, width, height, dpr, dim, sheen, zeit })
 *   - interaktionSetzen({ pointer, light, tiltX, tiltY })
 *   - quelleSetzen(bildOderCanvas, srcW, srcH)
 *   - zeichnenBeiBedarf()      -> plant höchstens 1 Einzel-Frame (kein Dauerlauf)
 *   - cssFallbackStil()        -> Stilobjekt für den CSS-Fallback
 *   - dispose()                -> gibt diesen Handle frei (GPU-Release beim letzten Handle)
 */
function werteGleich(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i += 1) {
      const k = ka[i];
      if (a[k] !== b[k]) return false;
    }
    return true;
  }
  return false;
}

function flaecheGleich(alt, neu) {
  if (!alt || !neu) return false;
  const ka = Object.keys(alt);
  const kb = Object.keys(neu);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i += 1) {
    const k = ka[i];
    if (!werteGleich(alt[k], neu[k])) return false;
  }
  return true;
}

export function glasRendererErstellen({
  canvas = null,
  wurzel = null,
  stufe = "standard",
  thema = "hell",
  a11y = null,
  debug = false,
  onModusWechsel = null,
  onFrameOk = null,
  umwelt = null,
} = {}) {
  const fenster = (umwelt && umwelt.fenster) || (typeof window !== "undefined" ? window : null);
  const dokument = (umwelt && umwelt.dokument) || (typeof document !== "undefined" ? document : null);
  const handleId = Symbol("glas-handle");
  let freigegeben = false;

  if (!gemeinsamerHost) {
    gemeinsamerHost = erstelleGemeinsamenHost({ canvas, wurzel, fenster, dokument, debug: debug === true });
  }
  const host = gemeinsamerHost;
  host.handles.add(handleId);
  host.konfigurationAktualisieren({ stufe, thema, a11y, ...(debug ? { debug: true } : null), onModusWechsel, onFrameOk, handleId });

  function berechneHandleStatus() {
    if (freigegeben) {
      return { aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "disposed" };
    }
    return host.ermittleStatus(handleId);
  }

  function statusMelden() {
    if (typeof onModusWechsel === "function") {
      onModusWechsel(berechneHandleStatus());
    }
  }

  const handle = {
    status: berechneHandleStatus,
    istAktiv: () => berechneHandleStatus().aktiv,
    maxPanes: () => (host.kern ? host.kern.maxPanes : 0),
    rendererInfo: () => ({
      renderer: host.kern ? host.kern.rendererName || "" : "",
      software: !!(host.kern && host.kern.istSoftware),
    }),
    statistik: berechneInterneStatistik,
    cssFallbackStil(overrideStufe, overrideThema) {
      const st = berechneHandleStatus();
      return erzeugeCssFallbackStil(st.fallback || "css-glas", {
        stufe: overrideStufe ?? host.zustand.stufe,
        thema: overrideThema ?? host.zustand.thema,
      });
    },
    konfigurationSetzen(patch = {}) {
      if (freigegeben) return berechneHandleStatus();
      host.konfigurationAktualisieren({ ...patch, handleId });
      host.beiBedarfPlanen();
      return berechneHandleStatus();
    },
    interaktionSetzen(patch = {}) {
      if (freigegeben) return;
      host.interaktionAktualisieren(patch);
      host.beiBedarfPlanen();
    },
    quelleSetzen(bildOderCanvas, srcW, srcH) {
      if (freigegeben || !host.kern) return false;
      host.kern.quelleSetzen(bildOderCanvas, srcW, srcH);
      host.sceneDirty = true;
      host.beiBedarfPlanen();
      return true;
    },
    flaecheRegistrieren(id, daten = {}) {
      if (freigegeben) return "css-glas";
      if (!id) return "css-glas";
      return host.flaecheSetzen(handleId, id, daten);
    },
    flaecheEntfernen(id) {
      if (freigegeben || !id) return;
      host.flaecheLoeschen(id);
    },
    zeichnenBeiBedarf() {
      if (freigegeben) return false;
      return host.beiBedarfPlanen();
    },
    dispose() {
      if (freigegeben) return;
      freigegeben = true;
      host.handleFreigeben(handleId);
      if (host.handles.size === 0 && gemeinsamerHost === host) {
        gemeinsamerHost = null;
        host.alleFreigeben();
      }
      statusMelden();
    },
  };

  return handle;
}

function erstelleGemeinsamenHost({ canvas, wurzel, fenster, dokument, debug = false }) {
  const handles = new Set();
  const handleCallbacks = new Map();
  const handleFrameCallbacks = new Map();
  const handleA11yOverrides = new Map();
  const flaechen = new Map();
  const abgemeldet = [];

  const zustand = {
    stufe: "standard",
    thema: "hell",
    width: canvas && canvas.width ? canvas.width : 1,
    height: canvas && canvas.height ? canvas.height : 1,
    dpr: fenster && fenster.devicePixelRatio ? fenster.devicePixelRatio : 1,
    dim: 0,
    sheen: null,
    zeit: 0,
    licht: { x: 180, y: -120 },
    zeiger: { x: -10000, y: -10000 },
    tiltX: 0,
    tiltY: 0,
    camera: 780,
  };

  let zielCanvas = canvas || (dokument && typeof dokument.createElement === "function" ? dokument.createElement("canvas") : null);
  let kern = null;
  let webglVersucht = false;
  let kontextVerloren = false;
  let sichtbar = true;
  let sceneDirty = true;
  let glassDirty = true;
  let ausstehendeGroesse = null;
  let debugGl = debug === true;
  let rafId = 0;
  let frames = 0;
  let frameOk = false;
  let letzterStatusKey = "";
  let intersectionObserver = null;
  let resizeObserver = null;

  function a11yZusammenfassen() {
    const zusammen = {};
    for (const ov of handleA11yOverrides.values()) {
      if (!ov || typeof ov !== "object") continue;
      for (const [k, v] of Object.entries(ov)) {
        if (v === true) zusammen[k] = true;
        else if (zusammen[k] === undefined && v !== undefined) zusammen[k] = v;
      }
    }
    return liesA11yFlags(fenster, dokument, wurzel, zusammen);
  }

  function stelleKernSicher() {
    if (kern && !kern.istZerstoert()) return kern;
    if (webglVersucht && !kern) return null;
    if (!zielCanvas || typeof zielCanvas.getContext !== "function") {
      webglVersucht = true;
      return null;
    }
    webglVersucht = true;
    try {
      kern = erstelleGpuKern(zielCanvas, { debug: debugGl });
      if (kern) {
        kern.groesseSetzen(zustand.width, zustand.height, zustand.dpr);
        const param = berechneMaterialParameter({ stufe: zustand.stufe, thema: zustand.thema });
        kern.auroraSetzen(param.auroraColors, param.auroraBase, zustand.dim);
        sceneDirty = true;
        glassDirty = true;
      }
    } catch {
      kern = null;
    }
    return kern;
  }

  function ermittleStatus() {
    const flags = a11yZusammenfassen();
    const erstCheck = a11yStatusErmitteln({ ...flags, webglVerfuegbar: true, kontextVerloren });
    if (!erstCheck.aktiv) return erstCheck;
    const verfuegbar = !!stelleKernSicher();
    return a11yStatusErmitteln({ ...flags, webglVerfuegbar: verfuegbar, kontextVerloren });
  }

  function benachrichtigeBeiStatusWechsel() {
    const st = ermittleStatus();
    const key = `${st.modus}|${st.grund || ""}`;
    if (key === letzterStatusKey) return;
    letzterStatusKey = key;
    for (const cb of handleCallbacks.values()) {
      if (typeof cb === "function") cb(st);
    }
  }

  function stoppeGeplantenFrame() {
    if (!rafId) return;
    if (rafId > 0 && fenster && typeof fenster.cancelAnimationFrame === "function") {
      fenster.cancelAnimationFrame(rafId);
    }
    rafId = 0;
  }

  function benachrichtigeFrameOk(ok) {
    if (frameOk === ok) return;
    frameOk = ok;
    for (const cb of handleFrameCallbacks.values()) {
      if (typeof cb === "function") cb(ok);
    }
  }

  function zeichneSofort() {
    rafId = 0;
    const st = ermittleStatus();
    benachrichtigeBeiStatusWechsel();
    if (!st.aktiv || !kern || kern.istZerstoert()) return false;
    if (!sichtbar || (dokument && dokument.hidden)) return false;
    if (ausstehendeGroesse) {
      const naechsteGroesse = ausstehendeGroesse;
      ausstehendeGroesse = null;
      konfigurationAktualisieren(naechsteGroesse);
    }
    if (zustand.width <= 0 || zustand.height <= 0) return false;
    if (!sceneDirty && !glassDirty) return false;

    const param = berechneMaterialParameter({ stufe: zustand.stufe, thema: zustand.thema });
    if (sceneDirty) {
      kern.auroraSetzen(param.auroraColors, param.auroraBase, zustand.dim);
      kern.hintergrundZeichnen(zustand.zeit);
      sceneDirty = false;
    }

    const liste = [];
    const maxPanes = kern.maxPanes;
    for (const f of flaechen.values()) {
      if (liste.length >= maxPanes) break;
      if (!f || f.sichtbar === false || f.wiederholt === true) continue;
      const mat = berechneMaterialParameter({
        stufe: f.stufe ?? zustand.stufe,
        thema: zustand.thema,
        halfWidth: f.halfWidth,
        halfHeight: f.halfHeight,
        radius: f.radius,
        continuous: f.continuous ?? true,
        overrides: f.overrides,
      });
      liste.push({
        x: endlicheZahl(f.x, 0),
        y: endlicheZahl(f.y, 0),
        halfWidth: Math.max(1, endlicheZahl(f.halfWidth, 120)),
        halfHeight: Math.max(1, endlicheZahl(f.halfHeight, 60)),
        radius: mat.radius,
        frost: mat.frost,
        chroma: mat.chroma,
        pull: mat.pull,
        tint: mat.tint,
        depth: mat.depth,
        rounding: mat.rounding,
        dome: mat.dome,
        ior: mat.ior,
        lens: f.lens || [0, 0, 0, 0],
        glow: f.glow ?? mat.glow,
        shadow: mat.shadow,
        press: f.press ?? 0,
        shape: mat.shape,
      });
    }

    let drawOk = frameOk;
    if (glassDirty) {
      drawOk = kern.glasZeichnen(liste, zustand.licht, zustand.zeiger, {
        tiltX: zustand.tiltX,
        tiltY: zustand.tiltY,
        camera: zustand.camera,
        sheen: zustand.sheen ?? param.sheen,
        debug: debugGl,
      });
    }
    glassDirty = false;
    frames += 1;
    benachrichtigeFrameOk(!!drawOk);
    return !!drawOk;
  }

  function beiBedarfPlanen() {
    if (handles.size === 0) return false;
    if (!sichtbar || (dokument && dokument.hidden)) return false;
    const st = ermittleStatus();
    benachrichtigeBeiStatusWechsel();
    if (!st.aktiv) {
      stoppeGeplantenFrame();
      return false;
    }
    if (!sceneDirty && !glassDirty && !ausstehendeGroesse) return false;
    if (rafId) return true;
    if (fenster && typeof fenster.requestAnimationFrame === "function") {
      rafId = fenster.requestAnimationFrame(() => zeichneSofort());
      return true;
    }
    /* FB7-06: Kein synchroner Render-Stall ohne rAF — einmalig per Microtask planen. */
    if (typeof queueMicrotask === "function") {
      rafId = -1;
      queueMicrotask(() => {
        if (rafId !== -1) return;
        zeichneSofort();
      });
      return true;
    }
    return false;
  }

  function konfigurationAktualisieren(patch) {
    if (patch.handleId && patch.onModusWechsel) {
      handleCallbacks.set(patch.handleId, patch.onModusWechsel);
    }
    if (patch.handleId && patch.onFrameOk) {
      handleFrameCallbacks.set(patch.handleId, patch.onFrameOk);
    }
    if (patch.handleId && patch.a11y !== undefined) {
      handleA11yOverrides.set(patch.handleId, patch.a11y);
    }
    if (patch.stufe !== undefined) {
      const naechsteStufe = normalisiereStufe(patch.stufe);
      if (naechsteStufe !== zustand.stufe) {
        zustand.stufe = naechsteStufe;
        glassDirty = true;
      }
    }
    if (patch.thema !== undefined) {
      const naechstesThema = normalisiereThema(patch.thema);
      if (naechstesThema !== zustand.thema) {
        zustand.thema = naechstesThema;
        sceneDirty = true;
        glassDirty = true;
        benachrichtigeFrameOk(false);
        if (!sichtbar && zielCanvas && typeof zielCanvas.getBoundingClientRect === "function") {
          const r = zielCanvas.getBoundingClientRect();
          const vh = fenster && Number.isFinite(fenster.innerHeight) ? fenster.innerHeight : Infinity;
          const vw = fenster && Number.isFinite(fenster.innerWidth) ? fenster.innerWidth : Infinity;
          if (r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw) {
            sichtbar = true;
          }
        }
      }
    }
    if (patch.dim !== undefined) {
      const naechstesDim = klammern(endlicheZahl(patch.dim, 0), 0, 0.9);
      if (naechstesDim !== zustand.dim) {
        zustand.dim = naechstesDim;
        sceneDirty = true;
        glassDirty = true;
      }
    }
    if (patch.sheen !== undefined) {
      const naechsterSheen = patch.sheen === null ? null : klammern(endlicheZahl(patch.sheen, 0.4), 0, 1);
      if (naechsterSheen !== zustand.sheen) {
        zustand.sheen = naechsterSheen;
        glassDirty = true;
      }
    }
    if (patch.zeit !== undefined) {
      const naechsteZeit = endlicheZahl(patch.zeit, 0);
      if (naechsteZeit !== zustand.zeit) {
        zustand.zeit = naechsteZeit;
        sceneDirty = true;
        glassDirty = true;
      }
    }
    if (patch.debug !== undefined) {
      debugGl = patch.debug === true;
    }
    if (patch.width !== undefined || patch.height !== undefined || patch.dpr !== undefined) {
      if (patch.width !== undefined || patch.height !== undefined) {
        ausstehendeGroesse = null;
      }
      const naechsteBreite = Math.max(1, endlicheZahl(patch.width, zustand.width));
      const naechsteHoehe = Math.max(1, endlicheZahl(patch.height, zustand.height));
      const naechsteDpr = Math.max(1, endlicheZahl(patch.dpr, zustand.dpr));
      if (naechsteBreite !== zustand.width || naechsteHoehe !== zustand.height || naechsteDpr !== zustand.dpr) {
        zustand.width = naechsteBreite;
        zustand.height = naechsteHoehe;
        zustand.dpr = naechsteDpr;
        if (kern && !kern.istZerstoert()) {
          kern.groesseSetzen(zustand.width, zustand.height, zustand.dpr);
        }
        sceneDirty = true;
        glassDirty = true;
      }
    }
    benachrichtigeBeiStatusWechsel();
  }

  function interaktionAktualisieren(patch) {
    if (patch.pointer) {
      const nx = endlicheZahl(patch.pointer.x, zustand.zeiger.x);
      const ny = endlicheZahl(patch.pointer.y, zustand.zeiger.y);
      if (nx !== zustand.zeiger.x || ny !== zustand.zeiger.y) {
        zustand.zeiger = { x: nx, y: ny };
        glassDirty = true;
      }
    }
    if (patch.light) {
      const nx = endlicheZahl(patch.light.x, zustand.licht.x);
      const ny = endlicheZahl(patch.light.y, zustand.licht.y);
      if (nx !== zustand.licht.x || ny !== zustand.licht.y) {
        zustand.licht = { x: nx, y: ny };
        glassDirty = true;
      }
    }
    if (patch.tiltX !== undefined) {
      const nextTiltX = klammern(endlicheZahl(patch.tiltX, 0), -0.6, 0.6);
      if (nextTiltX !== zustand.tiltX) {
        zustand.tiltX = nextTiltX;
        glassDirty = true;
      }
    }
    if (patch.tiltY !== undefined) {
      const nextTiltY = klammern(endlicheZahl(patch.tiltY, 0), -0.6, 0.6);
      if (nextTiltY !== zustand.tiltY) {
        zustand.tiltY = nextTiltY;
        glassDirty = true;
      }
    }
  }

  function flaecheSetzen(handleId, id, daten) {
    if (daten && daten.wiederholt === true) {
      flaechen.delete(id);
      return "css-glas";
    }
    const st = ermittleStatus();
    if (!st.aktiv) return st.fallback || "css-glas";
    const maxPanes = kern ? kern.maxPanes : 0;
    if (!flaechen.has(id) && flaechen.size >= maxPanes) {
      return "css-glas";
    }
    const eintrag = { ...daten, handleId };
    if (flaechen.has(id) && flaecheGleich(flaechen.get(id), eintrag)) {
      return "webgl";
    }
    flaechen.set(id, eintrag);
    glassDirty = true;
    beiBedarfPlanen();
    return "webgl";
  }

  function flaecheLoeschen(id) {
    if (flaechen.delete(id)) {
      glassDirty = true;
      beiBedarfPlanen();
    }
  }

  function handleFreigeben(handleId) {
    handles.delete(handleId);
    handleCallbacks.delete(handleId);
    handleFrameCallbacks.delete(handleId);
    handleA11yOverrides.delete(handleId);
    for (const [id, daten] of flaechen.entries()) {
      if (daten && daten.handleId === handleId) flaechen.delete(id);
    }
    glassDirty = true;
  }

  /* --- Ereignisse & Beobachter (sauber abmeldbar in alleFreigeben) --- */
  if (zielCanvas && typeof zielCanvas.addEventListener === "function") {
    const onLost = (event) => {
      if (event && typeof event.preventDefault === "function") event.preventDefault();
      kontextVerloren = true;
      stoppeGeplantenFrame();
      benachrichtigeFrameOk(false);
      if (kern) {
        kern.zerstoeren();
        kern = null;
      }
      benachrichtigeBeiStatusWechsel();
    };
    const onRestored = () => {
      kontextVerloren = false;
      webglVersucht = false;
      sceneDirty = true;
      glassDirty = true;
      benachrichtigeBeiStatusWechsel();
      beiBedarfPlanen();
    };
    zielCanvas.addEventListener("webglcontextlost", onLost);
    zielCanvas.addEventListener("webglcontextrestored", onRestored);
    abgemeldet.push(() => {
      zielCanvas.removeEventListener("webglcontextlost", onLost);
      zielCanvas.removeEventListener("webglcontextrestored", onRestored);
    });
  }

  if (dokument && typeof dokument.addEventListener === "function") {
    const onVisibility = () => {
      if (dokument.hidden) {
        stoppeGeplantenFrame();
      } else {
        beiBedarfPlanen();
      }
    };
    dokument.addEventListener("visibilitychange", onVisibility);
    abgemeldet.push(() => dokument.removeEventListener("visibilitychange", onVisibility));
  }

  if (fenster && typeof fenster.matchMedia === "function") {
    for (const query of Object.values(A11Y_MEDIEN)) {
      try {
        const mq = fenster.matchMedia(query);
        if (mq && typeof mq.addEventListener === "function") {
          const onMedia = () => {
            const st = ermittleStatus();
            if (!st.aktiv) stoppeGeplantenFrame();
            else {
              sceneDirty = true;
              glassDirty = true;
              beiBedarfPlanen();
            }
            benachrichtigeBeiStatusWechsel();
          };
          mq.addEventListener("change", onMedia);
          abgemeldet.push(() => mq.removeEventListener("change", onMedia));
        }
      } catch {
        /* Medienabfrage nicht unterstützt */
      }
    }
  }

  if (fenster && typeof fenster.IntersectionObserver === "function" && zielCanvas) {
    try {
      intersectionObserver = new fenster.IntersectionObserver((eintraege) => {
        const eintrag = Array.isArray(eintraege) ? eintraege[0] : null;
        if (!eintrag) return;
        sichtbar = !!eintrag.isIntersecting;
        if (sichtbar) beiBedarfPlanen();
        else stoppeGeplantenFrame();
      });
      if (typeof intersectionObserver.observe === "function") {
        intersectionObserver.observe(zielCanvas);
      }
    } catch {
      intersectionObserver = null;
    }
  }

  if (fenster && typeof fenster.ResizeObserver === "function" && zielCanvas) {
    try {
      resizeObserver = new fenster.ResizeObserver((eintraege) => {
        if (handles.size === 0) return;
        const eintrag = Array.isArray(eintraege) ? eintraege[0] : null;
        const rect = eintrag && eintrag.contentRect;
        if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || !(rect.width > 0 && rect.height > 0)) return;
        const naechsteBreite = Math.max(1, rect.width);
        const naechsteHoehe = Math.max(1, rect.height);
        if (naechsteBreite === zustand.width && naechsteHoehe === zustand.height) {
          ausstehendeGroesse = null;
          return;
        }
        ausstehendeGroesse = { width: naechsteBreite, height: naechsteHoehe };
        beiBedarfPlanen();
      });
      if (typeof resizeObserver.observe === "function") {
        resizeObserver.observe(zielCanvas);
      }
    } catch {
      resizeObserver = null;
    }
  }

  function alleFreigeben() {
    ausstehendeGroesse = null;
    stoppeGeplantenFrame();
    if (intersectionObserver && typeof intersectionObserver.disconnect === "function") {
      intersectionObserver.disconnect();
    }
    if (resizeObserver && typeof resizeObserver.disconnect === "function") {
      resizeObserver.disconnect();
    }
    abgemeldet.forEach((fn) => fn());
    abgemeldet.length = 0;
    flaechen.clear();
    handles.clear();
    handleCallbacks.clear();
    handleFrameCallbacks.clear();
    handleA11yOverrides.clear();
    frameOk = false;
    if (kern) {
      kern.zerstoeren();
      kern = null;
    }
  }

  return {
    get kern() { return kern; },
    get sceneDirty() { return sceneDirty; },
    set sceneDirty(v) { sceneDirty = v; },
    get glassDirty() { return glassDirty; },
    set glassDirty(v) { glassDirty = v; },
    get rafId() { return rafId; },
    get frames() { return frames; },
    get frameOk() { return frameOk; },
    handles,
    flaechen,
    zustand,
    ermittleStatus,
    konfigurationAktualisieren,
    interaktionAktualisieren,
    flaecheSetzen,
    flaecheLoeschen,
    beiBedarfPlanen,
    handleFreigeben,
    alleFreigeben,
  };
}
