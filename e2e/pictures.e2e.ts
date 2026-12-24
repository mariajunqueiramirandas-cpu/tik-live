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

test("pictures of each step of the gift ladder, once its sticker is on the wall", async ({ page }) => {
  await open(page);
  const steps: string[] = await page.evaluate(() => (window as any).__lab.steps);
  for (const step of steps) {
    await open(page);
    await page.evaluate((s) => {
      const lab = (window as any).__lab;
      lab.ladder(s);
      lab.frame(4 + 13);
    }, step);
    await shoot(page, `ladder-${step}`);
  }
  for (const page_ of [0, 1, 2]) {
    await open(page);
    await page.evaluate((p) => {
      (window as any).__lab.perks(true, p);
      (window as any).__lab.frame(7);
    }, page_);
    await shoot(page, `ladder-menu-${page_ + 1}`);
  }
  // What a viewer's gifts add up to, the king, and who takes the crown next.
  await open(page);
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.boss("mari.souza", 480_000, 201, { name: "caio", inMs: 80_000 });
    lab.sum(99);
    lab.frame(6);
  });
  await shoot(page, "king-and-sum");
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.boss("mari.souza", 480_000, 100);
    lab.scene(lab.scenes[0]);
    lab.sum(150, 199, "batiza a IA");
    lab.frame(9);
  });
  await shoot(page, "king-in-a-game");
  await open(page);
  await page.evaluate(() => {
    (window as any).__lab.roomParty();
    (window as any).__lab.frame(8);
  });
  await shoot(page, "ladder-room-party");
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.powers(null);
    lab.scene(lab.scenes[0]);
    lab.ladder("850", false);
    lab.frame(14);
  });
  await shoot(page, "ladder-in-a-game");
});

test("pictures of a visit from the robot: announced, playing, and the prizes back", async ({ page }) => {
  await open(page);
  const at = async (from: number, to: number) => {
    for (let t = from; t <= to; t += 0.1) await page.evaluate((time) => (window as any).__lab.frame(time), t);
  };
  await page.evaluate(() => (window as any).__lab.apply({ t: "hook", text: "O ROBÔ VAI JOGAR · PRESENTE AJUDA OU FERRA ELE" }));
  await at(4.1, 6);
  await shoot(page, "visit-1-announced");
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "hook", text: null });
    lab.apply({ t: "segment", title: "A IA joga" });
    lab.robot("lava");
  });
  await page.waitForTimeout(1_000);
  await at(6.1, 13);
  await shoot(page, "visit-2-playing");
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.robot(false);
    lab.apply({ t: "segment", title: "Pode perguntar" });
    lab.perks(true, 0);
  });
  await at(13.1, 13.5);
  await shoot(page, "visit-3-leaving");
  await at(13.6, 16);
  await shoot(page, "visit-4-prizes-back");
});

test("pictures of the stage dressed up for Christmas", async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).__lab.natal());
  await page.waitForTimeout(500);
  await page.evaluate(() => (window as any).__lab.frame(8));
  await shoot(page, "natal-rest");
  await page.evaluate(() => (window as any).__lab.robot("lava"));
  await page.waitForTimeout(1_000);
  await page.evaluate(() => (window as any).__lab.frame(16));
  await shoot(page, "natal-robot");
});
