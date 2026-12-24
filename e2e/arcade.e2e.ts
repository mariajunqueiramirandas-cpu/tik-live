import { expect, test, type Page } from "@playwright/test";

/** The robot's games on the lab's stage (ADR-0053), on a manual clock. */
const LAB = "http://localhost:5199/lab.html?clock=manual&bare";
/** Stage pixels of a kind inside a box (stage coordinates), every `step`. */
async function count(page: Page, [x0, y0, x1, y1]: readonly number[], kind: "red" | "green" | "lit"): Promise<number> {
  return page.evaluate(
    ([box, want]) => {
      const canvas = document.getElementById("stage") as HTMLCanvasElement;
      const gl = canvas.getContext("webgl2")!;
      const [left, top, right, bottom] = box as [number, number, number, number];
      const scale = canvas.width / 1080;
      const [w, h] = [Math.round((right - left) * scale), Math.round((bottom - top) * scale)];
      const out = new Uint8Array(w * h * 4);
      gl.readPixels(Math.round(left * scale), Math.round(canvas.height - bottom * scale), w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      let n = 0;
      for (let i = 0; i < out.length; i += 4) {
        const [r, g, b] = [out[i]!, out[i + 1]!, out[i + 2]!];
        if (want === "red" ? r > 190 && g < 70 && b < 70 : want === "green" ? g > 150 && r < 60 && b < 140 : r + g + b > 500) n++;
      }
      return n / (w * h);
    },
    [[x0, y0, x1, y1], kind] as const,
  );
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 540, height: 960 });
  await page.goto(LAB);
  await page.evaluate(async () => {
    await (window as any).__lab.fontsReady();
    await (window as any).__lab.ready();
  });
}

/** Starts a game and plays it to `t` seconds. */
async function play(page: Page, kind: string, t: number): Promise<void> {
  await page.evaluate((k) => (window as any).__lab.robot(k, 7, "safe"), kind);
  // The games load when the first one starts.
  await expect.poll(() => page.evaluate(() => (window as any).__lab.engine.arcade !== null)).toBe(true);
  await page.evaluate((end) => {
    for (let at = 0; at <= end; at += 0.25) (window as any).__lab.frame(at);
  }, t);
}

const error = (page: Page) => page.evaluate(() => (window as any).__lab.telemetry().error);
/** Where a gift's slip lands, and what the first two steps on the menu do. */
const SLIP = [40, 470, 520, 500] as const;
const FIRST = [4, 1156, 24, 1202] as const;
const SECOND = [220, 1156, 240, 1202] as const;
/** Whichever page of the menu is up, its first step is all red or all green. */
const menu = async (page: Page) => Math.max(await count(page, FIRST, "red"), await count(page, FIRST, "green"));

for (const kind of ["garcom", "pinguim", "lava", "capivara", "goleiro"]) {
  test(`the robot plays ${kind}, with what every gift does on screen, and a gift shows its sender at once`, async ({ page }) => {
    await open(page);
    await play(page, kind, 4.5);
    expect(await count(page, FIRST, "green"), "1 helps").toBeGreaterThan(0.6);
    expect(await count(page, SECOND, "red"), "2 wrecks").toBeGreaterThan(0.6);
    const before = await count(page, SLIP, "red");
    await page.evaluate(() => {
      const lab = (window as any).__lab;
      lab.throwGift(30, "caio");
      for (let at = 4.55; at < 5.5; at += 0.05) lab.frame(at);
    });
    expect(await page.evaluate(() => (window as any).__lab.robotState().log.at(-1))).toMatchObject({ side: "hurt", tier: 2, by: "caio" });
    expect(await count(page, FIRST, "red"), "the menu turns to 30, which wrecks").toBeGreaterThan(0.6);
    expect(await count(page, SLIP, "red"), "caio's slip").toBeGreaterThan(before + 0.3);
    expect(await error(page)).toBeNull();
  });
}

test("the room's likes fill the bar over the game, and it comes down with the race", async ({ page }) => {
  await open(page);
  await play(page, "goleiro", 5);
  const bar = async (value: number | null, from: number) => {
    await page.evaluate(
      ([v, start]) => {
        const lab = (window as any).__lab;
        if (v === null) lab.apply({ t: "arcade_likes", race: null });
        else lab.likes(v, 1_000, 3);
        for (let at = start as number; at < (start as number) + 2; at += 0.1) lab.frame(at);
      },
      [value, from] as const,
    );
    return count(page, [700, 460, 800, 464], "red");
  };
  expect(await bar(300, 5.1), "a third full").toBeLessThan(0.1);
  expect(await bar(750, 7.2), "three quarters full").toBeGreaterThan(0.5);
  expect(await bar(null, 9.4), "gone").toBeLessThan(0.1);
  expect(await error(page)).toBeNull();
});

test("the robot's game waits under a chat minigame, and leaves when it stops", async ({ page }) => {
  await open(page);
  await play(page, "lava", 5);
  const at = (t: number) => page.evaluate((time) => (window as any).__lab.frame(time), t);
  await page.evaluate(() => (window as any).__lab.scene("trivia"));
  for (const t of [5.5, 6, 7]) await at(t);
  expect(await menu(page), "covered").toBeLessThan(0.2);
  await page.evaluate(() => (window as any).__lab.scene(null));
  for (const t of [7.5, 8, 9]) await at(t);
  expect(await menu(page), "back").toBeGreaterThan(0.6);
  await page.evaluate(() => (window as any).__lab.robot(false));
  for (const t of [9.5, 10, 12]) await at(t);
  expect(await menu(page), "gone").toBeLessThan(0.2);
  expect(await error(page)).toBeNull();
});
