/**
 * The Christmas lights and the snow (ADR-0056): one instanced draw each.
 * Everything moves in the vertex shader, so the CPU writes them once.
 */
export const FESTIVE_VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_place;  // x, y, angle, wire length (snow: fall speed)
layout(location = 2) in vec4 a_piece;  // kind (0 wire, 1 bulb, 2 flake), ink, phase, size (below 0: around the host)
uniform vec2 u_res;
uniform float u_time;
uniform float u_level;
uniform vec4 u_host;  // the host's speaker: x, y, body radius, how much of it shows
out vec2 v_p;
out vec3 v_ink;
out float v_alpha;
out float v_lit;
flat out int v_kind;
const vec3 INKS[4] = vec3[4](vec3(1.0, 0.16, 0.14), vec3(0.12, 0.86, 0.3), vec3(1.0, 0.76, 0.12), vec3(0.2, 0.62, 1.0));
void main() {
  int kind = int(a_piece.x + 0.5);
  float size = abs(a_piece.w);
  vec2 at = a_place.xy;
  float len = a_place.w;
  v_alpha = u_level;
  if (a_piece.w < 0.0) {
    // In body radii around the host; smaller with it, but a phone still has to show them.
    at = u_host.xy + at * u_host.z;
    len *= u_host.z;
    size *= mix(0.72, 1.0, clamp((u_host.z - 92.0) / 73.0, 0.0, 1.0));
    v_alpha *= u_host.w;
  }
  vec2 c = a_corner - 0.5;
  vec2 q;
  v_lit = 0.0;
  float angle = a_place.z;
  if (kind == 0) {
    q = c * vec2(len + 3.0, 9.0);
    v_p = q;
  } else if (kind == 1) {
    // Slow, each at its own time: nothing on this wall flashes.
    v_lit = 0.3 + 0.7 * smoothstep(-0.5, 0.45, sin(u_time * 1.9 + a_piece.z));
    v_p = c * 4.4;
    q = v_p * size * 0.5;
    // Hung by its cap.
    q.y += size * 0.62;
  } else {
    angle = 0.0;
    at.y = mod(at.y + u_time * a_place.w, 2000.0) - 40.0;
    at.x += sin(u_time * 0.6 + a_piece.z) * 26.0;
    v_p = c * 2.0;
    q = v_p * size * 0.5;
    v_alpha *= 0.85;
    // Thin where the words are: the caption, and the AI notice, which gets none.
    float words = smoothstep(840.0, 900.0, at.y) * (1.0 - smoothstep(1290.0, 1340.0, at.y)) * smoothstep(40.0, 100.0, at.x) * (1.0 - smoothstep(980.0, 1040.0, at.x));
    v_alpha *= 1.0 - words * 0.7;
    vec2 n = max(abs(at - vec2(124.0, 190.0)) - vec2(90.0, 30.0), 0.0);
    v_alpha *= smoothstep(14.0, 40.0, length(n));
  }
  float cs = cos(angle), sn = sin(angle);
  vec2 world = at + vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
  v_ink = INKS[int(a_piece.y + 0.5) & 3];
  v_kind = kind;
  gl_Position = vec4(world.x / u_res.x * 2.0 - 1.0, 1.0 - world.y / u_res.y * 2.0, 0.0, 1.0);
}`;

export const FESTIVE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_p;
in vec3 v_ink;
in float v_alpha;
in float v_lit;
flat in int v_kind;
out vec4 o;
float fill(float d) {
  float aa = max(fwidth(d), 0.001);
  return 1.0 - smoothstep(-aa, aa, d);
}
void main() {
  if (v_kind == 0) {
    // Dark green wire, with a black line so it reads on any paint.
    float a = fill(abs(v_p.y) - 3.4);
    vec3 col = mix(vec3(0.02, 0.03, 0.02), vec3(0.07, 0.3, 0.13), fill(abs(v_p.y) - 1.8));
    o = vec4(col, 1.0) * a * v_alpha;
    return;
  }
  if (v_kind == 2) {
    float a = 1.0 - smoothstep(0.55, 1.0, length(v_p));
    o = vec4(vec3(0.95, 0.98, 1.0), 1.0) * a * v_alpha;
    return;
  }
  // A fat bulb, flat ink and a black line, on its cap.
  vec2 p = v_p;
  float taper = 0.8 - 0.22 * smoothstep(0.1, 1.0, p.y);
  float body = length(vec2(p.x / taper, p.y * 0.92)) - 0.86;
  vec2 k = abs(p - vec2(0.0, -1.02)) - vec2(0.34, 0.26);
  float cap = max(k.x, k.y);
  float shape = min(body, cap);
  float outer = fill(shape - 0.17);
  vec3 ink = v_ink * (0.42 + 0.58 * v_lit) + vec3(1.0, 0.95, 0.8) * 0.5 * v_lit * exp(-dot(p, p) * 3.2);
  vec3 col = mix(vec3(0.02), ink, fill(body));
  col = mix(col, vec3(0.08, 0.34, 0.15), fill(cap) * (1.0 - fill(body)));
  col += vec3(0.55) * fill(length(p - vec2(-0.28, -0.32)) - 0.13);
  float halo = exp(-max(shape, 0.0) * 2.6) * (1.0 - smoothstep(1.5, 2.2, length(p))) * v_lit * 0.5 * (1.0 - outer);
  o = vec4(col * outer + v_ink * halo, outer + halo * 0.15) * v_alpha;
}`;
