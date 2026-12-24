import { expect, test, type Page } from "@playwright/test";

/**
 * What the room unlocks together (ADR-0058), in a real browser: pictures of
 * every event in each of its phases (CI keeps them), and that nothing fails.
 */
const LAB = "http://localhost:5199/lab.html?clock=manual&caption=0&bare";
const DIR = "test-results/stage-pictures";

async function open(page: Page, extra = ""): Promise<void> {
  await page.setViewportSize({ width: 540, height: 960 });
  await page.goto(LAB + extra);
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    await lab.fontsReady();
    await lab.ready();
    if (!location.search.includes("robot")) lab.hud(true);
    lab.goals(true);
    lab.ticker(true);
    lab.frame(4);
  });
}

const run = (page: Page, steps: Array<[string, unknown[]] | number>) =>
  page.evaluate((list) => {
    const lab = (window as any).__lab;
    for (const step of list) typeof step === "number" ? lab.frame(step) : lab[step[0]](...step[1]);
  }, steps);
const shoot = (page: Page, name: string) => page.locator("#stage").screenshot({ path: `${DIR}/room-${name}.png` });
const healthy = async (page: Page) => expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();

test("pictures of what the room unlocks, from the bar to the vote", async ({ page }) => {
  await open(page);
  const events: string[] = (await page.evaluate(() => (window as any).__lab.events)).slice(0, 8);
  let t = 4;
  for (const event of events) {
    await run(page, [["room", ["fill", event]], (t += 2)]);
    await shoot(page, `${event}-1-fill`);
    await run(page, [["room", ["land", event]], (t += 1.2)]);
    if (event === "tomatada" || event === "tribunal") await shoot(page, `${event}-2-land`);
    await run(page, [(t += 5), ["room", ["on", event]], (t += 1.5), ["toss", [event, 0, 5]], (t += 0.35)]);
    await run(page, [["toss", [event, 1, 3, "bia"]], (t += 0.45)]);
    await shoot(page, `${event}-3-on`);
    await run(page, [(t += 4)]);
  }
  await run(page, [["room", ["vote"]], (t += 2)]);
  await shoot(page, "vote");
  await run(page, [["room", ["fill", "copa", { waiting: true }]], (t += 2)]);
  await shoot(page, "waiting");
  await healthy(page);
});

test("pictures of the robot's events over its game", async ({ page }) => {
  await open(page, "&robot=garcom");
  const events: string[] = (await page.evaluate(() => (window as any).__lab.events)).slice(8);
  let t = 6;
  for (const event of events) {
    await run(page, [["room", ["fill", event]], (t += 2)]);
    await shoot(page, `${event}-1-fill`);
    await run(page, [["room", ["land", event]], (t += 1.2)]);
    if (event === "apocalipse") await shoot(page, `${event}-2-land`);
    await run(page, [(t += 5), ["room", ["on", event]], (t += 1)]);
    await shoot(page, `${event}-3-on`);
  }
  await run(page, [["room", ["vote", "anjo", { options: [{ event: "enxame", votes: 3 }, { event: "cabo", votes: 5 }] }]], (t += 2)]);
  await shoot(page, "robot-vote");
  await healthy(page);
});
