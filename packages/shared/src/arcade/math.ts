import type { Run } from "./types";

/** Only + - * / sqrt here (ADR-0053): these give the same bits in every JavaScript engine; sines and powers don't. */
export function clamp(v: number, low: number, high: number): number {
  return v < low ? low : v > high ? high : v;
}

/** Between -size and size. */
export function spread(run: Pick<Run, "random">, size: number): number {
  return (run.random() * 2 - 1) * size;
}

/** One draw from a generator whose whole state is an integer (mulberry32): the next state and a number in 0..1. */
export function draw(r: number): [number, number] {
  const state = (r + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [state, ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296];
}
