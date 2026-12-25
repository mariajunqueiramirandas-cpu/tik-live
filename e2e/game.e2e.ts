import { expect, test, type Page } from "@playwright/test";

/**
 * Game scenes, effects and gifts on the engine lab (ADR-0023), with the
 * manual clock. Pixel probes like engine.e2e.ts: each scene must draw its
 * own board in its own accent, the character must make room for it, and
 * nothing may report an error in telemetry.
 */
const LAB = "http://localhost:5199/lab.html?clock=manual&caption=0";

type Rgba = [number, number, number, number];
type Rect = [number, number, number, number];

/** Accent per scene (packages/engine/src/game/model.ts PALETTES). */
const ACCENTS: Record<string, [number, number, number]> = {
  trivia: [0xff, 0xdd, 0x00],
  poll: [0xff, 0x7d, 0xb2],
  scramble: [0xff, 0xdd, 0x00],
  number: [0xff, 0xff, 0xff],
  truefalse: [0xff, 0xff, 0xff],
  math: [0xff, 0xc8, 0x73],
  riddle: [0xff, 0x9c, 0xc4],
  fastest: [0xff, 0xb0, 0x00],
  tug: [0xff, 0xdd, 0x00],
  potato: [0xff, 0x7a, 0x1a],
};

/** The album slot of first place, on the scoreboard and the podium. */
const FIRST_PLACE: [number, number, number, number] = [396, 700, 684, 900];

async function probe(page: Page, x: number, y: number): Promise<Rgba> {
  return page.evaluate(
    ([sx, sy]) => {
      const canvas = document.getElementById("stage") as HTMLCanvasElement;
      const gl = canvas.getContext("webgl2")!;
      const px = Math.round((sx / 1080) * canvas.width);
      const py = canvas.height - 1 - Math.round((sy / 1920) * canvas.height);
      const out = new Uint8Array(4);
      gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return [...out] as Rgba;
    },
    [x, y] as const,
  );
}

/** Pixels in a stage rect (sampled every `step` px) that pass `test`. */
async function count(page: Page, rect: [number, number, number, number], step: number, kind: "bright" | "green" | "gold"): Promise<number> {
  return page.evaluate(
    ([[x0, y0, x1, y1], s, k]) => {
      const canvas = document.getElementById("stage") as HTMLCanvasElement;
      const gl = canvas.getContext("webgl2")!;
      const w = canvas.width;
      const h = canvas.height;
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      let n = 0;
      for (let y = y0; y < y1; y += s) {
        for (let x = x0; x < x1; x += s) {
          const px = Math.round((x / 1080) * w);
          const py = h - 1 - Math.round((y / 1920) * h);
          const i = (py * w + px) * 4;
          const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
          if (k === "bright" && r + g + b > 500) n++;
          if (k === "green" && g > 150 && g > r + 40 && g > b + 10) n++;
          if (k === "gold" && r > 180 && g > 140 && b < 120) n++;
        }
      }
      return n;
    },
    [rect, step, kind] as const,
  );
}

const near = ([r, g, b]: Rgba, [ar, ag, ab]: [number, number, number], tolerance = 70) =>
  Math.abs(r - ar) < tolerance && Math.abs(g - ag) < tolerance && Math.abs(b - ab) < tolerance;
const brightness = ([r, g, b]: Rgba) => r + g + b;

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`${LAB}&${query}`);
  await page.evaluate(async () => {
    await (window as any).__lab.fontsReady();
    await (window as any).__lab.ready();
  });
}

const error = (page: Page) => page.evaluate(() => (window as any).__lab.telemetry().error);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 540, height: 960 });
});

test("every game scene draws its board, in its own accent, under a smaller character", async ({ page }) => {
  await open(page, "bare");
  const scenes: string[] = await page.evaluate(() => (window as any).__lab.scenes);
  expect(scenes.length).toBeGreaterThanOrEqual(18);
  for (const name of scenes) {
    await open(page, `scene=${name}`);
    await page.evaluate(() => (window as any).__lab.frame(3));
    expect(await error(page), name).toBeNull();
    // The character moved up and shrank to make room: its body is near y 326.
    expect(brightness(await probe(page, 540, 300)), `${name}: character up top`).toBeGreaterThan(300);
    // The board has text and shapes.
    expect(await count(page, [100, 450, 980, 1200], 12, "bright"), `${name}: board content`).toBeGreaterThan(40);
    const kind = name.replace(/-(reveal|running|finish|boom)$|4$/, "");
    // No timer once a round is revealed, and none on the potato: its fuse is secret.
    if (/-(reveal|boom)$/.test(name) || kind === "scoreboard" || kind === "podium" || kind === "potato") continue;
    // Open rounds: the timer bar (2/3 left) is in the scene's accent.
    expect(near(await probe(page, 200, 540), ACCENTS[kind]!), `${name}: timer in accent`).toBe(true);
  }
});

test("reveals highlight the right answer and the scoreboard builds a podium", async ({ page }) => {
  for (const name of ["trivia-reveal", "truefalse-reveal", "scramble-reveal"]) {
    await open(page, `scene=${name}`);
    await page.evaluate(() => (window as any).__lab.frame(3));
    expect(await count(page, [84, 600, 996, 1440], 8, "green"), `${name}: green highlight`).toBeGreaterThan(20);
  }
  await open(page, "scene=scoreboard");
  await page.evaluate(() => (window as any).__lab.frame(3));
  expect(await count(page, FIRST_PLACE, 8, "gold"), "first place's sticker, printed in yellow").toBeGreaterThan(60);
});

test("the loop's podium keeps first place hidden until it's revealed", async ({ page }) => {
  await open(page, "scene=podium");
  await page.evaluate(() => (window as any).__lab.frame(3));
  expect(await error(page)).toBeNull();
  expect(await count(page, FIRST_PLACE, 8, "gold"), "first place still an empty slot").toBeLessThan(5);
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "game", scene: { kind: "podium", title: "Pódio geral", places: [{ name: "mari.souza", points: 1240 }, { name: "lu.desenha", points: 985 }, { name: "duda", points: 610 }], suspense: null } });
    lab.frame(4.5);
  });
  expect(await count(page, FIRST_PLACE, 8, "gold"), "first place's sticker once revealed").toBeGreaterThan(60);
});

test("same-round updates stay in place, new rounds transition, null goes back to the show", async ({ page }) => {
  await open(page, "scene=poll");
  await page.evaluate(() => (window as any).__lab.frame(3));
  const timer = await probe(page, 200, 540);
  // A tally update: no entrance replays, the board is still fully there right after.
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "game", scene: { kind: "poll", round: 2, rounds: 5, phase: "open", remainingMs: 17_000, durationMs: 30_000, question: "Pizza com abacaxi: sim ou não?", options: ["Sim, doce e salgado combinam", "Nunca, isso é um crime"], tally: [80, 20] } });
    lab.frame(3.05);
  });
  expect(near(await probe(page, 200, 540), [timer[0], timer[1], timer[2]], 30), "board stays put").toBe(true);
  // Back to the show: the board leaves and the character returns to the middle.
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.scene(null);
    lab.frame(6);
  });
  expect(near(await probe(page, 200, 540), [timer[0], timer[1], timer[2]], 30), "board gone").toBe(false);
  expect(brightness(await probe(page, 540, 410)), "character back in the middle").toBeGreaterThan(300);
  expect(await error(page)).toBeNull();
});

test("the board survives a lost GPU context", async ({ page }) => {
  await open(page, "scene=trivia");
  await page.evaluate(() => (window as any).__lab.frame(3));
  await page.evaluate(async () => {
    const ext = (window as any).__lab.loseContext();
    await new Promise((r) => setTimeout(r, 100));
    ext.restoreContext();
    await new Promise((r) => setTimeout(r, 300));
    (window as any).__lab.frame(3.5);
  });
  expect(near(await probe(page, 200, 540), ACCENTS.trivia!), "timer after restore").toBe(true);
  expect(await count(page, [100, 450, 980, 1200], 12, "bright"), "board text after restore").toBeGreaterThan(40);
  expect(await error(page)).toBeNull();
});

test("every effect and gift tier plays without errors; big gifts get a banner", async ({ page }) => {
  await open(page, "bare");
  const effects: string[] = await page.evaluate(() => (window as any).__lab.effects);
  let t = 1;
  for (const effect of effects) {
    t += 2;
    await page.evaluate(([e, time]) => {
      (window as any).__lab.fx(e);
      (window as any).__lab.frame(time);
    }, [effect, t] as const);
    expect(await error(page), effect).toBeNull();
  }
  await page.evaluate((time) => {
    (window as any).__lab.gift("galaxy");
    (window as any).__lab.frame(time + 1.2);
  }, t);
  expect(await count(page, [140, 700, 940, 950], 8, "gold"), "gold banner").toBeGreaterThan(10);
  expect(await error(page)).toBeNull();
});

test("each class of gift takes more of the stage than the one below it", async ({ page }) => {
  await open(page, "bare");
  await page.evaluate(() => (window as any).__lab.frame(2));
  const colors = () =>
    page.evaluate(() => {
      const canvas = document.getElementById("stage") as HTMLCanvasElement;
      const gl = canvas.getContext("webgl2")!;
      const data = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const out: number[] = [];
      for (let y = 0; y < canvas.height; y += 12) for (let x = 0; x < canvas.width; x += 12) out.push(...data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 3));
      return out;
    });
  const empty = await colors();
  let t = 2;
  let before = 0;
  // When each one's sticker is up: the supreme one writes the giver's name first.
  for (const [gift, at] of [["rose", 0.7], ["heart-me", 0.7], ["rocket", 0.9], ["galaxy", 0.9], ["lion", 3.4]] as const) {
    await page.evaluate(([name, time]) => {
      (window as any).__lab.gift(name);
      (window as any).__lab.frame(time);
    }, [gift, t + at] as const);
    const now = await colors();
    let changed = 0;
    for (let i = 0; i < now.length; i += 3) if (Math.abs(now[i]! - empty[i]!) + Math.abs(now[i + 1]! - empty[i + 1]!) + Math.abs(now[i + 2]! - empty[i + 2]!) > 90) changed++;
    expect(changed, `${gift} against the one before`).toBeGreaterThan(before);
    before = changed;
    // Let its lights go out before the next one.
    t += 200;
    await page.evaluate((time) => (window as any).__lab.frame(time), t);
    expect(await error(page), gift).toBeNull();
  }
});

test("only the top likers are drawn beside TikTok's notices and comments, and nothing under them", async ({ page }) => {
  // Measured on a phone: TikTok's "entrou" notices and comment feed cover the stream from y 1325 down,
  // starting at the left. The top likers have the right side (ADR-0068), above the input bar (y 1908).
  const comments: Rect = [60, 1330, 640, 1900];
  const likers: Rect = [660, 1384, 1032, 1844];
  const around: Rect[] = [[640, 1330, 1032, 1370], [640, 1856, 1032, 1900]];
  await open(page, "bare");
  await page.evaluate(() => (window as any).__lab.frame(2));
  const empty = await count(page, comments, 10, "bright");
  const emptyAround = await Promise.all(around.map((rect) => count(page, rect, 10, "bright")));
  const emptyLikers = await count(page, likers, 4, "bright");
  const check = async (name: string) => {
    expect(await count(page, comments, 10, "bright"), `${name}: under the comments`).toBeLessThanOrEqual(empty + 6);
    for (const [i, rect] of around.entries()) expect(await count(page, rect, 10, "bright"), `${name}: around the top likers`).toBeLessThanOrEqual((emptyAround[i] as number) + 6);
    expect(await count(page, likers, 4, "bright"), `${name}: the top likers`).toBeGreaterThan(emptyLikers + 200);
  };
  for (const name of ["trivia", "truefalse", "poll4", "tug", "potato", "scoreboard"]) {
    await page.evaluate((scene) => {
      const lab = (window as any).__lab;
      lab.hud(true);
      lab.goals(true);
      lab.ticker(true);
      lab.scene(scene);
      lab.caption("Rodada quatro de cinco, e agora é a pergunta mais difícil de todas, valendo pontos em dobro!");
    }, name);
    await page.evaluate(() => (window as any).__lab.frame(((window as any).__t = ((window as any).__t ?? 2) + 3)));
    await check(name);
  }
  // And at rest: the caption ends above it too.
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.scene(null);
    lab.caption("Chat, vocês estão prontos para a próxima rodada? Valendo pontos em dobro pra quem acertar primeiro!");
    lab.frame(((window as any).__t += 4));
  });
  await check("at rest");
  expect(await error(page)).toBeNull();
});
