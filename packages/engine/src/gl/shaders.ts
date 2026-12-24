/**
 * GLSL ES 3.00 shaders (ADR-0009). Coordinates are logical stage pixels
 * (1080x1920, y down); `rect` places a unit quad on the stage.
 */

export const RECT_VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
uniform vec2 u_res;
uniform vec4 u_rect;
out vec2 v_uv;
void main() {
  vec2 p = u_rect.xy + a_corner * u_rect.zw;
  v_uv = a_corner;
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
}`;

const NOISE = /* glsl */ `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/**
 * The light on the paredão (ADR-0052): how much of each color reaches every
 * point of the wall (rgb), and the haze that glows by itself (a). Everything
 * here is soft, so it renders at a fraction of the output and WALL_FRAGMENT
 * reads it back at full size.
 */
export const LIGHT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_gold;
uniform vec4 u_orb;      // x, y, body radius, alpha
uniform float u_glow;
uniform float u_flash;
uniform vec2 u_fx;       // spotlight 0..1, gold over the whole stage 0..1
uniform float u_party;   // how hard the moving heads work, 0..1
// A moving head's pool of light: an ellipse sliding over the wall.
float pool(vec2 px, vec2 c, vec2 r, float a) {
  float cs = cos(a), sn = sin(a);
  vec2 d = px - c;
  d = vec2(d.x * cs + d.y * sn, -d.x * sn + d.y * cs) / r;
  return smoothstep(1.0, 0.55, length(d));
}
void main() {
  vec2 px = v_uv * u_res;
  float t = u_time;
  // The street at night: more light up top, falling off to the pavement.
  vec3 light = vec3(1.0, 0.96, 0.9) * mix(0.62, 0.3, smoothstep(0.1, 0.95, v_uv.y));
  // The host lights the wall around it.
  float d = length(px - u_orb.xy);
  float near = exp(-d / (u_orb.z * 2.6));
  light += (mix(vec3(1.0), u_primary, 0.45) * 0.95 * near + u_secondary * 0.25 * exp(-d / (u_orb.z * 4.6))) * u_glow * u_orb.w;
  light += u_gold * u_flash * 1.1 * exp(-d / (u_orb.z * 3.4));
  // Three moving heads sweep the boxes.
  float reach = 0.35 + 0.5 * u_party;
  light += mix(vec3(1.0), u_primary, 0.8) * reach * pool(px, vec2(540.0 + 470.0 * sin(t * 0.31), 980.0 + 380.0 * sin(t * 0.23 + 1.0)), vec2(210.0, 300.0), 0.5 * sin(t * 0.31));
  light += mix(vec3(1.0), u_secondary, 0.8) * reach * pool(px, vec2(540.0 - 450.0 * sin(t * 0.27 + 0.6), 1240.0 + 420.0 * cos(t * 0.19)), vec2(190.0, 320.0), -0.5 * sin(t * 0.27));
  light += vec3(1.0, 0.86, 0.55) * reach * 0.8 * pool(px, vec2(540.0 + 420.0 * cos(t * 0.21), 560.0 + 420.0 * sin(t * 0.29 + 2.0)), vec2(170.0, 250.0), 0.4 * cos(t * 0.21));
  float haze = near * 0.16 * u_glow * u_orb.w;
  // Spotlight: one hard cone from above, everything else goes down.
  if (u_fx.x > 0.0) {
    float r = u_orb.z;
    float spread = r * (0.9 + 1.3 * clamp(px.y / max(u_orb.y, 1.0), 0.0, 1.4));
    float cone = smoothstep(spread, spread * 0.82, abs(px.x - u_orb.x)) * smoothstep(u_orb.y + r * 3.1, u_orb.y + r * 1.9, px.y);
    light = mix(light, vec3(0.1) + vec3(1.0, 0.95, 0.82) * 1.5 * cone, u_fx.x);
    haze = mix(haze, cone * 0.1, u_fx.x);
  }
  light += u_gold * u_fx.y * 1.3;
  vec2 vv = v_uv - 0.5;
  light *= 1.0 - dot(vv, vv) * 0.8;
  o = vec4(light, haze);
}`;

/**
 * The paredão itself: the wall's data texture (stage/wall.ts) painted, lit
 * and moved. Red is painted wood, green is black or steel, blue is LED. The
 * four big cones jump with the sound by reading the texture a little closer
 * to or further from their centers, so a beat costs nothing extra. The
 * dither is fixed: noise that changes every frame would make the encoder
 * redo the whole wall every frame.
 */
export const WALL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_wall;
uniform sampler2D u_light;
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_paint;
uniform vec3 u_primary;
uniform vec3 u_led;
uniform vec4 u_beat;  // cone travel, LED level, how gold the wall is, how fast the LEDs run
${NOISE}
void main() {
  vec2 px = v_uv * u_res;
  vec2 c = vec2(px.x < 540.0 ? 270.0 : 810.0, px.y < 1340.0 ? 1068.0 : 1612.0);
  vec2 d = px - c;
  float l = length(d) / 232.0;
  float push = u_beat.x * (1.0 - smoothstep(0.1, 0.86, l));
  vec3 w = texture(u_wall, (c + d * (1.0 - push * 0.07)) / u_res).rgb;
  vec4 light = texture(u_light, vec2(v_uv.x, 1.0 - v_uv.y));
  vec3 paint = u_paint;
  if (u_beat.z > 0.0) {
    // Gold leaf: bands of light slide over it. Nothing else on this stage is metal.
    float band = sin((px.x + px.y * 0.55) * 0.0052 - u_time * 0.7) * 0.5 + 0.5;
    vec3 leaf = mix(vec3(0.62, 0.33, 0.02), vec3(1.0, 0.8, 0.26), band);
    leaf += vec3(1.0, 0.95, 0.75) * pow(band, 14.0) * 0.6;
    paint = mix(paint, leaf, u_beat.z);
  }
  vec3 col = w.r * paint * light.rgb;
  col += w.g * vec3(0.92, 0.97, 1.0) * (0.12 + light.rgb * 0.95) * (1.0 + push * 0.9);
  float around = atan(d.y, d.x) / 6.28318;
  float run = 0.55 + 0.45 * sin(around * 6.28318 * 4.0 - u_time * u_beat.w);
  col += w.b * u_led * u_beat.y * mix(1.0, run * 1.4, step(0.01, u_beat.w));
  // The LEDs spill onto the frame and the box around them.
  col += u_led * u_beat.y * 0.16 * exp(-abs(l - 0.89) * 16.0) * step(l, 1.6);
  col += u_primary * light.a;
  col += (hash(px) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;

/**
 * The host's own speaker: the character floats where its dust cap would be,
 * and the cone moves with its voice. One quad around the character.
 */
export const SPEAKER_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform float u_time;
uniform float u_px;      // one screen pixel, in speaker radii
uniform float u_push;    // cone travel
uniform float u_body;    // the character's radius, in speaker radii
uniform float u_glow;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_led;
uniform vec4 u_level;    // LED level, LED run speed, gold 0..1, alpha
const float EXTENT = 1.12;
float ring(float r, float at, float w) { return smoothstep(w, 0.0, abs(r - at)); }
void main() {
  vec2 p = (v_uv - 0.5) * 2.0 * EXTENT;
  float r = length(p);
  float aa = u_px * 1.2;
  float a = atan(p.y, p.x);
  float body = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  float shadow = (1.0 - smoothstep(0.96, EXTENT, length(p - vec2(0.0, 0.03)))) * 0.75;
  // Light comes off the character at the center, and a little from above.
  float lit = exp(-max(0.0, r - u_body) * 3.4) * (0.35 + u_glow * 0.75);
  float top = 0.5 - 0.5 * p.y;
  vec3 lamp = mix(vec3(1.0), u_primary, 0.6);
  // Steel frame.
  vec3 steel = vec3(0.13, 0.135, 0.15) + vec3(0.36) * top * top;
  float bolt = fract((a / 6.28318) * 8.0 + 0.5) - 0.5;
  vec2 bp = vec2(bolt * 6.28318 / 8.0 * 0.948, r - 0.948);
  float bd = length(bp);
  steel = mix(steel, vec3(0.05), 1.0 - smoothstep(0.03, 0.03 + aa * 2.0, bd));
  steel = mix(steel, vec3(0.78, 0.8, 0.84) * (0.6 + top * 0.5), 1.0 - smoothstep(0.021, 0.021 + aa * 2.0, bd));
  vec3 gold = mix(vec3(0.5, 0.26, 0.02), vec3(1.0, 0.82, 0.32), 0.5 + 0.5 * sin(a * 3.0 + u_time * 1.4));
  steel = mix(steel, gold, u_level.z);
  vec3 col = steel;
  // Rubber surround: a half-round that stretches as the cone moves.
  float travel = u_push * 0.03;
  float s = clamp((r - 0.72) / 0.165, 0.0, 1.0);
  float bulge = sin(s * 3.14159);
  vec3 rubber = vec3(0.028) + vec3(0.2) * pow(bulge, 3.0) * (0.35 + 0.65 * top) + lamp * 0.24 * lit * smoothstep(0.7, 0.1, s);
  // Paper cone, ribbed, deeper toward the middle.
  float q = r / (0.72 + travel);
  float ribs = 0.5 + 0.5 * cos((q - u_push * 0.12) * 62.0);
  vec3 cone = vec3(0.03, 0.03, 0.036) + vec3(0.05) * q * q;
  cone += lamp * lit * (0.2 + 0.13 * ribs) + u_secondary * 0.1 * smoothstep(0.45, 1.0, q) * u_glow;
  cone *= 0.8 + 0.2 * smoothstep(1.0, 0.82, q);
  vec3 inner = mix(cone, rubber, smoothstep(0.72 - aa, 0.72 + aa, r));
  col = mix(inner, vec3(0.012), smoothstep(0.885 - aa, 0.885 + aa, r));
  col = mix(col, steel, smoothstep(0.915 - aa, 0.915 + aa, r));
  // LED ring in the gap.
  float run = mix(1.0, 0.45 + 0.75 * (0.5 + 0.5 * sin(a * 4.0 - u_time * u_level.y)), step(0.01, u_level.y));
  float led = 1.0 - smoothstep(0.009, 0.009 + aa * 1.5, abs(r - 0.9));
  col += u_led * u_level.x * run * (led + 0.3 * exp(-abs(r - 0.9) * 26.0));
  // The character's shadow on its own cone.
  col *= 1.0 - 0.45 * smoothstep(u_body * 1.35, u_body * 0.9, length(p - vec2(0.0, u_body * 0.16)));
  float alpha = max(body, shadow * (1.0 - body));
  o = vec4(col * body, alpha) * u_level.w;
}`;

export const GLOW_DOT_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
in float v_alpha;
out vec4 o;
uniform vec3 u_color;
void main() {
  float d = length(v_uv) * 2.0;
  float a = (smoothstep(0.35, 0.0, d) + smoothstep(1.0, 0.0, d) * 0.35) * v_alpha;
  o = vec4(u_color * a, a);
}`;

export const ORB_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform float u_time;
uniform float u_amp;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_ink;
uniform vec3 u_gold;
uniform float u_desat;
uniform float u_flash;
uniform float u_squash;
uniform float u_extent;  // quad half-size, in body radii
uniform float u_px;      // one screen pixel, in body radii
uniform vec4 u_eye;      // openness, width, happy arc, heart
uniform vec4 u_eye2;     // lid cut, brow, sparkle, blink
uniform vec2 u_gaze;
uniform vec4 u_mouth;    // open, smile, round, smirk
uniform vec2 u_vowel;    // while talking: round (o, u), wide (i, e)
uniform float u_blush;
uniform float u_alpha;   // cross-fade with the other character style
uniform float u_rot;     // spin and head tilt, radians

float sdEllipse(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// An upper half ring (∩) of radius r, stroke half-width t, with round caps.
float sdArcUp(vec2 p, float r, float t) {
  if (p.y <= 0.0) return abs(length(p) - r) - t;
  return min(length(p - vec2(r, 0.0)), length(p - vec2(-r, 0.0))) - t;
}
float sdArcDown(vec2 p, float r, float t) { return sdArcUp(vec2(p.x, -p.y), r, t); }
float dot2(vec2 v) { return dot(v, v); }
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float fill(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }

void main() {
  vec2 p = rot(u_rot) * ((v_uv - 0.5) * 2.0 * u_extent);
  p.x /= (1.0 + u_squash);
  p.y /= (1.0 - u_squash);
  float aa = u_px * 1.2;

  float ang = atan(p.y, p.x);
  float wob = 1.0 + 0.025 * sin(3.0 * ang + u_time * 1.7) + 0.018 * sin(2.0 * ang - u_time * 1.1) + u_amp * 0.022 * sin(5.0 * ang + u_time * 7.0);
  float dBody = length(p) - wob;
  float body = fill(dBody, aa);

  // Body: lit from the top left, primary into secondary toward the rim.
  float g = clamp(length(p - vec2(-0.3, -0.35)) / 1.35, 0.0, 1.0);
  vec3 c2 = mix(u_primary, u_secondary, 0.65);
  vec3 col = mix(vec3(1.0), u_primary, smoothstep(0.0, 0.27, g));
  col = mix(col, c2, smoothstep(0.27, 0.8, g));
  col = mix(col, u_secondary, smoothstep(0.8, 1.0, g));
  col += u_primary * smoothstep(-0.25, 0.0, dBody) * 0.22;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(lum) * 0.9, u_desat);
  col = mix(col, u_gold, u_flash * 0.22);

  // Gloss.
  float gloss = fill(sdEllipse(rot(-0.6) * (p - vec2(-0.38, -0.5)), vec2(0.2, 0.1)), aa * 3.0 + 0.03);
  col = mix(col, vec3(1.0), gloss * 0.35);

  // Face.
  vec2 gaze = u_gaze * 0.08;
  float ink = 0.0;
  float shine = 0.0;
  float open = max(0.03, u_eye.x * (1.0 - u_eye2.w * 0.93));
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    vec2 c = vec2(side * 0.32, -0.08) + gaze;
    vec2 q = p - c;
    float dEye = sdEllipse(q, vec2(0.13 * u_eye.y, 0.2 * open));
    float dHappy = sdArcUp(q - vec2(0.0, 0.07), 0.13, 0.034);
    vec2 hp = vec2(q.x, -q.y) / 0.19 + vec2(0.0, 0.55);
    float dHeart = sdHeart(hp) * 0.19;
    float d = mix(dEye, dHappy, u_eye.z);
    d = mix(d, dHeart, u_eye.w);
    // Mischief: a flat upper lid cuts the top of the eye.
    float lid = mix(-0.3, 0.02, u_eye2.x) * open;
    d = max(d, lid - q.y);
    float eye = fill(d, aa);
    ink = max(ink, eye);
    float r = (0.035 + u_eye2.z * 0.025) * clamp(open, 0.0, 1.0) * (1.0 - u_eye.z) * (1.0 - u_eye.w);
    shine = max(shine, fill(length(q - vec2(0.045, -0.08 * open)) - r, aa) * eye);
    shine = max(shine, fill(length(q - vec2(-0.035, 0.06 * open)) - r * 0.45 * u_eye2.z, aa) * eye);
    // Sad brows.
    vec2 b0 = c + vec2(-0.12 * side, -0.35); // inner end, raised
    vec2 b1 = c + vec2(0.13 * side, -0.27);  // outer end, lower
    ink = max(ink, fill(sdSegment(p, b0, b1) - 0.022, aa) * u_eye2.y);
  }

  vec2 m = rot(u_mouth.w * 0.35) * (p - vec2(0.0, 0.3) - gaze * 0.5) + vec2(u_mouth.w * 0.03, 0.0);
  float talk = smoothstep(0.03, 0.14, u_mouth.x);
  float dLine = sdSegment(m, vec2(-0.08, 0.0), vec2(0.08, 0.0)) - 0.025;
  float smile = clamp(u_mouth.y, -1.0, 1.0);
  float dCurve = smile >= 0.0 ? mix(dLine, sdArcDown(m + vec2(0.0, 0.035), 0.09, 0.025), smile)
                              : mix(dLine, sdArcUp(m - vec2(0.0, 0.05), 0.08, 0.025), -smile);
  vec2 openR = vec2(0.1 + u_mouth.x * 0.07, 0.03 + u_mouth.x * 0.17);
  openR *= vec2(1.0 - u_vowel.x * 0.38 + u_vowel.y * 0.28, 1.0 + u_vowel.x * 0.1 - u_vowel.y * 0.35);
  float dOpen = sdEllipse(m - vec2(0.0, 0.02), openR);
  float dRound = length(m - vec2(0.0, 0.02)) - 0.05;
  float dm = mix(dCurve, dOpen, talk);
  dm = mix(dm, dRound, u_mouth.z * (1.0 - talk));
  ink = max(ink, fill(dm, aa));

  float blush = 0.0;
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    vec2 bq = (p - vec2(side * 0.5, 0.16) - gaze) / vec2(0.12, 0.06);
    blush += exp(-dot(bq, bq) * 1.6);
  }
  col = mix(col, u_secondary, clamp(blush, 0.0, 1.0) * u_blush * 0.5);
  col = mix(col, u_ink, ink);
  col = mix(col, vec3(1.0), shine * 0.92);

  // The light around it is on the wall (LIGHT_FRAGMENT).
  o = vec4(col * body, body) * u_alpha;
}`;

export const VOICE_LINE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec4 u_rect;
uniform float u_time;
uniform float u_amp;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_gold;
uniform float u_flash;
uniform float u_px;
uniform float u_alpha;
uniform vec4 u_mood;  // speed, calm (sleepy, sad), jitter (confused), warmth (love, shy)
float wave(float x, float t, float phase, float a) {
  float edge = sin(clamp((x - 160.0) / 760.0, 0.0, 1.0) * 3.14159);
  float w = sin(x * 0.02 + t * 6.0 * u_mood.x + phase) * 0.6 + sin(x * 0.045 - t * 9.0 * u_mood.x + phase * 1.7) * 0.4;
  w += sin(x * 0.13 + t * 17.0 + phase * 3.1) * u_mood.z * 0.45;
  return w * edge * a * (1.0 - u_mood.y * 0.55);
}
void main() {
  vec2 px = u_rect.xy + v_uv * u_rect.zw;
  float cy = u_rect.y + u_rect.w * 0.5;
  float a = 8.0 + u_amp * 120.0;
  float fade = smoothstep(40.0, 260.0, px.x) * (1.0 - smoothstep(820.0, 1040.0, px.x));
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float d = abs(px.y - (cy + wave(px.x, u_time, fi * 2.1, a * (1.0 - fi * 0.28))));
    float core = 1.0 - smoothstep(2.0 - fi * 0.5, 2.0 + u_px * 2.0, d);
    float halo = exp(-d / (16.0 + u_amp * 14.0)) * 0.45;
    vec3 c = i == 0 ? u_primary : (i == 1 ? u_secondary : mix(u_primary, u_secondary, 0.5));
    c = mix(c, u_secondary, u_mood.w * 0.5);
    c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), u_mood.y * 0.45);
    c = mix(c, u_gold, u_flash * 0.5);
    float s = (core * 0.75 + halo) * (1.0 - fi * 0.3) * fade;
    col += c * s;
    alpha += s * 0.6;
  }
  o = vec4(col, clamp(alpha, 0.0, 1.0)) * u_alpha;
}`;

/** A sprite showing one texture (most frames: no cross-fade running). */
export const SPRITE_SINGLE_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform float u_opacity;
void main() {
  o = texture(u_tex, v_uv) * u_opacity;
}`;

export const SPRITE_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform sampler2D u_tex2;
uniform float u_mix;
uniform float u_opacity;
void main() {
  o = mix(texture(u_tex, v_uv), texture(u_tex2, v_uv), u_mix) * u_opacity;
}`;

// ---------------------------------------------------------------------------
// Cloud broadcast capture (ADR-0020): the finished frame, converted on the
// rasterizer to I420 (BT.709, limited range) in the exact byte layout the
// encoder reads, so the CPU never converts or reorders pixels. The target is
// W/4 texels wide (4 samples per RGBA texel) and 1.5 * H rows: the Y plane,
// then U and V, two chroma rows per target row. Rows are numbered from the
// bottom, which is the order readPixels returns them in.

/** Covers the whole viewport; the YUV shaders work from gl_FragCoord. */
export const FULLSCREEN_VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
void main() {
  gl_Position = vec4(a_corner * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Luma: target rows 0..H-1, four pixels per texel. */
export const YUV_LUMA_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D u_frame;  // the stage, W x H, rows bottom-up
uniform ivec2 u_size;
const vec3 KY = vec3(0.2126, 0.7152, 0.0722);
float luma(int x, int row) {
  // Image row "row" counts from the top; the frame texture stores it at H-1-row.
  return dot(texelFetch(u_frame, ivec2(x, u_size.y - 1 - row), 0).rgb, KY);
}
void main() {
  int x = int(gl_FragCoord.x) * 4;
  int row = int(gl_FragCoord.y);
  o = vec4(luma(x, row), luma(x + 1, row), luma(x + 2, row), luma(x + 3, row)) * (219.0 / 255.0) + 16.0 / 255.0;
}`;

/** Chroma: target rows H..1.5H-1 hold U then V, each 2x2 block averaged by one bilinear fetch. */
export const YUV_CHROMA_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D u_frame;
uniform ivec2 u_size;
const vec3 KU = vec3(-0.1146, -0.3854, 0.5);
const vec3 KV = vec3(0.5, -0.4542, -0.0458);
vec3 block(int cx, int crow) {
  vec2 size = vec2(u_size);
  // The shared corner of the 2x2 block: bilinear filtering averages all four.
  return texture(u_frame, vec2(float(2 * cx + 1) / size.x, 1.0 - float(2 * crow + 1) / size.y)).rgb;
}
void main() {
  int k = int(gl_FragCoord.y) - u_size.y;      // 0 .. H/2 - 1
  int quarter = u_size.y / 4;
  vec3 K = k < quarter ? KU : KV;
  k -= k < quarter ? 0 : quarter;
  int perRow = u_size.x / 8;                    // texels per chroma row (W/2 samples)
  int c = int(gl_FragCoord.x);
  int crow = 2 * k + (c >= perRow ? 1 : 0);
  int cx = (c >= perRow ? c - perRow : c) * 4;
  o = vec4(dot(block(cx, crow), K), dot(block(cx + 1, crow), K), dot(block(cx + 2, crow), K), dot(block(cx + 3, crow), K)) * (224.0 / 255.0) + 128.0 / 255.0;
}`;
