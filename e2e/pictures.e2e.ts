import { test, type Page } from "@playwright/test";

/**
 * Pictures of the stage in a real browser: at rest, every class of gift and
 * every game. CI keeps them as the "stage-pictures" artifact, so a visual
 * change can be looked at from a pull request. Nothing here is compared:
 * the checks are in engine.e2e.ts and game.e2e.ts.
 */
const LAB = "http://localhost:5199/lab.html?clock=manual&caption=0&bare";
const DIR = "test-results/stage-pictures";

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 540, height: 960 });
  await page.goto(LAB);
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    await lab.fontsReady();
    await lab.ready();
    lab.apply({ t: "segment", title: "Pode perguntar" });
    lab.hud(true);
    lab.goals(true);
    lab.ticker(true);
    lab.frame(4);
  });
}

const shoot = (page: Page, name: string) => page.locator("#stage").screenshot({ path: `${DIR}/${name}.png` });

test("pictures of the stage at rest and of each class of gift", async ({ page }) => {
  for (const [gift, at] of [["rose", 0.8], ["heart-me", 0.9], ["rocket", 1.2], ["galaxy", 1.4], ["lion", 3.4]] as const) {
    await open(page);
    if (gift === "rose") await shoot(page, "rest");
    await page.evaluate(([name, time]) => {
      (window as any).__lab.gift(name);
      (window as any).__lab.frame(4 + time);
    }, [gift, at] as const);
    await shoot(page, `gift-${gift}`);
  }
});

test("pictures of every game", async ({ page }) => {
  await open(page);
  const scenes: string[] = await page.evaluate(() => (window as any).__lab.scenes);
  let t = 4;
  for (const name of scenes) {
    t += 4;
    await page.evaluate(([scene, time]) => {
      (window as any).__lab.scene(scene);
      (window as any).__lab.frame(time);
    }, [name, t] as const);
    await shoot(page, `game-${name}`);
  }
});
