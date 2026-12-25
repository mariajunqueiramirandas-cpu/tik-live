import { expect, test, type Page } from "@playwright/test";

/**
 * Rendering checks for the stage engine (ADR-0009) against the lab page,
 * with a manual clock so frames are deterministic. Pixel probes instead of
 * baseline images keep the checks stable across GPUs and font hinting.
 */
const LAB = "http://localhost:5199/lab.html?clock=manual";

type Rgba = [number, number, number, number];

async function probe(page: Page, x: number, y: number): Promise<Rgba> {
  // Stage coordinates (1080x1920, y down) to canvas pixels (y up).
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

const brightness = ([r, g, b]: Rgba) => r + g + b;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 540, height: 960 });
  await page.goto(LAB);
  await page.evaluate(() => (window as any).__lab.fontsReady());
});

test("every emotion renders a face on the orb", async ({ page }) => {
  const emotions: string[] = await page.evaluate(() => [...(window as any).__lab.emotions]);
  let t = 1;
  for (const emotion of emotions) {
    t += 3;
    await page.evaluate(([e, time]) => {
      (window as any).__lab.emotion(e);
      (window as any).__lab.frame(time);
    }, [emotion, t] as const);
    // Above the eyes and below the brows: always inside the body, whatever the bob.
    const body = await probe(page, 540, 410);
    expect(brightness(body), `${emotion}: orb body is lit`).toBeGreaterThan(300);
    const telemetry = await page.evaluate(() => (window as any).__lab.telemetry());
    expect(telemetry.error).toBeNull();
  }
});

test("captions and alerts appear when the host speaks and gifts arrive", async ({ page }) => {
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    // The stickers load with the effects.
    await lab.ready();
    lab.apply({ t: "speak", id: "c1", text: "Obrigado pelas rosas, pessoal do chat!", emotion: "happy", audioUrl: null, durationMs: 3000 });
    lab.apply({ t: "alert", kind: "gift", name: "mari", giftName: "Rose", count: 5, diamonds: 5 });
  });
  // The reveal starts once playback begins (a microtask later), so render separately.
  await page.evaluate(() => (window as any).__lab.frame(2.5));
  // Caption text sits under the moment stage; the gift's sticker has had its moment by now, and is pasted on the wall, bottom left.
  let lit = 0;
  for (let x = 140; x <= 940; x += 20) if (brightness(await probe(page, x, 920)) > 450) lit++;
  expect(lit, "caption pixels").toBeGreaterThan(2);
  let gold = 0;
  for (let y = 1200; y <= 1290; y += 10) {
    for (let x = 60; x <= 204; x += 6) {
      const [r, g, b] = await probe(page, x, y);
      if (r > 180 && g > 140 && b < 140) gold++;
    }
  }
  expect(gold, "the rose's sticker, printed on yellow").toBeGreaterThan(20);
});

test("the AI notice stays readable at rest, in a game and during a big gift", async ({ page }) => {
  // White letters on the dark wall, under the title at the left edge.
  const letters = async () => {
    let n = 0;
    for (let y = 172; y <= 204; y += 2) for (let x = 50; x <= 200; x += 4) if (brightness(await probe(page, x, y)) > 620) n++;
    return n;
  };
  await page.evaluate(() => (window as any).__lab.frame(2));
  expect(await letters(), "at rest").toBeGreaterThan(60);
  await page.evaluate(() => {
    (window as any).__lab.scene("trivia");
    (window as any).__lab.frame(5);
  });
  expect(await letters(), "in a game").toBeGreaterThan(60);
  await page.evaluate(() => {
    (window as any).__lab.gift("galaxy");
    (window as any).__lab.frame(6.5);
  });
  expect(await letters(), "under a big gift").toBeGreaterThan(60);
});

test("Christmas puts a hat on the host, gives way to a gift's outfit, and leaves the AI notice alone", async ({ page }) => {
  // The hat's red, above the eyes.
  const red = async () => {
    let n = 0;
    for (let y = 230; y <= 320; y += 6) for (let x = 440; x <= 600; x += 8) {
      const [r, g, b] = await probe(page, x, y);
      if (r > 190 && g < 80 && b < 80) n++;
    }
    return n;
  };
  const show = async (festive: boolean, t: number) => {
    await page.evaluate((on) => (window as any).__lab.natal(on), festive);
    // Its code loads the first time.
    await page.waitForTimeout(500);
    await page.evaluate((at) => (window as any).__lab.frame(at), t);
  };
  await page.evaluate(() => (window as any).__lab.frame(2));
  const before = await red();
  await show(true, 6);
  expect(await red(), "the hat").toBeGreaterThan(before + 60);
  let letters = 0;
  for (let y = 172; y <= 204; y += 2) for (let x = 50; x <= 200; x += 4) if (brightness(await probe(page, x, y)) > 620) letters++;
  expect(letters, "the AI notice").toBeGreaterThan(60);
  await page.evaluate(() => {
    (window as any).__lab.ladder("20", false);
    (window as any).__lab.frame(9);
  });
  const dressed = await red();
  await page.evaluate(() => {
    (window as any).__lab.powers(null);
    (window as any).__lab.frame(12);
  });
  expect(await red(), "the hat is back").toBeGreaterThan(dressed + 40);
  await show(false, 16);
  expect(await red(), "the everyday look").toBeLessThan(before + 10);
  expect(await page.evaluate(() => (window as any).__lab.telemetry().error)).toBeNull();
});

test("up next and the rankings show under the badge, and leave when emptied", async ({ page }) => {
  // The panel's top-left corner area, clear of the orb and the alerts.
  const lit = async () => {
    let n = 0;
    for (let y = 230; y <= 370; y += 8) for (let x = 60; x <= 340; x += 16) if (brightness(await probe(page, x, y)) > 450) n++;
    return n;
  };
  await page.evaluate(() => (window as any).__lab.frame(2));
  const before = await lit();
  await page.evaluate(() => {
    (window as any).__lab.hud(true);
    (window as any).__lab.frame(4);
  });
  expect(await lit(), "text in the panels").toBeGreaterThan(before + 8);
  // The top gifter's row is gold, on top of the kings card.
  let gold = 0;
  for (let y = 236; y <= 290; y += 6) for (let x = 60; x <= 340; x += 10) {
    const [r, g, b] = await probe(page, x, y);
    if (r > 180 && g > 140 && b < 140) gold++;
  }
  expect(gold, "the top gifter in gold").toBeGreaterThan(4);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
  // A vote takes the ranking card's place, then gives it back.
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "vote", vote: { title: "Jogo do quadro final", options: ["Quiz", "Charadas", "Dedo mais rápido"], tally: [4, 1, 9] } });
    lab.frame(5);
    lab.apply({ t: "boost", boost: "double", by: "duda" });
    lab.frame(5.5);
  });
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
  await page.evaluate(() => {
    (window as any).__lab.apply({ t: "vote", vote: null });
    (window as any).__lab.frame(5.6);
  });
  await page.evaluate(() => {
    (window as any).__lab.hud(false);
    (window as any).__lab.frame(8);
  });
  expect(await lit(), "panels faded out").toBeLessThanOrEqual(before + 2);
});

test("what the room is unlocking shows right of the character, lands as a poster, and leaves when hidden", async ({ page }) => {
  // The goal bars' area: right of the character, under the title's chips.
  const area = async (match: (rgba: Rgba) => boolean) => {
    let n = 0;
    for (let y = 230; y <= 322; y += 8) for (let x = 744; x <= 1020; x += 12) if (match(await probe(page, x, y))) n++;
    return n;
  };
  const bright = (rgba: Rgba) => brightness(rgba) > 450;
  await page.evaluate(() => (window as any).__lab.frame(2));
  const before = await area(bright);
  await page.evaluate(() => {
    (window as any).__lab.goals(true);
    (window as any).__lab.frame(3);
  });
  expect(await area(bright), "goal text and bars").toBeGreaterThan(before + 8);
  // The poster's sheet, under the character.
  const poster = async () => {
    let n = 0;
    for (let y = 720; y <= 1160; y += 40) for (let x = 100; x <= 980; x += 40) if (brightness(await probe(page, x, y)) > 380) n++;
    return n;
  };
  const posterBefore = await poster();
  await page.evaluate(() => {
    (window as any).__lab.reachGoal();
    (window as any).__lab.frame(3.5);
  });
  expect(await poster(), "the poster").toBeGreaterThan(posterBefore + 60);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
  await page.evaluate(() => {
    (window as any).__lab.goals(false);
    (window as any).__lab.frame(6);
  });
  expect(await area(bright), "panel faded out").toBeLessThanOrEqual(before + 2);
});

test("the call to passers-by drops in under the character and comes down again", async ({ page }) => {
  // Warm pink-to-orange pixels across the banner, above and below its white letters.
  const pink = async () => {
    let n = 0;
    for (const y of [756, 816]) {
      for (let x = 200; x <= 880; x += 20) {
        const [r, , b] = await probe(page, x, y);
        if (r > 200 && r - b > 50) n++;
      }
    }
    return n;
  };
  await page.evaluate(() => (window as any).__lab.frame(2));
  // The wall is vermilion: where the light hits it, a few points count.
  const before = await pink();
  await page.evaluate(() => {
    (window as any).__lab.hook(true);
    (window as any).__lab.levelUp("duda", 7);
    (window as any).__lab.frame(3.5);
  });
  expect(await pink(), "the banner").toBeGreaterThan(before + 8);
  await page.evaluate(() => {
    (window as any).__lab.hook(false);
    (window as any).__lab.frame(5);
  });
  expect(await pink(), "taken down").toBeLessThanOrEqual(before + 3);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
});

test("the support line stays up under the goals, and the gift showcase shows under the character", async ({ page }) => {
  const gold = ([r, g, b]: Rgba) => r > 180 && g > 140 && b < 140;
  const count = async (x0: number, x1: number, y0: number, y1: number, step: number, match: (rgba: Rgba) => boolean) => {
    let n = 0;
    for (let y = y0; y <= y1; y += 6) for (let x = x0; x <= x1; x += step) if (match(await probe(page, x, y))) n++;
    return n;
  };
  // The support line sits right under the goals (they end near y 440), the showcase in the moment stage under the character.
  const ticker = () => count(744, 1020, 464, 560, 12, gold);
  // Its lines take turns (gold for gifts, white for the free ways to help): up is any bright text there.
  const tickerUp = () => count(744, 1020, 464, 560, 8, (rgba) => brightness(rgba) > 450);
  const showcase = () => count(70, 1010, 710, 844, 30, gold);
  await page.evaluate(() => (window as any).__lab.frame(2));
  const before = { ticker: await ticker(), tickerUp: await tickerUp(), showcase: await showcase() };
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.goals(true);
    lab.ticker(true);
    lab.perks(true);
    lab.frame(3.5);
  });
  expect(await ticker(), "the support line's first, gold line").toBeGreaterThan(before.ticker + 6);
  expect(await showcase(), "the showcase's gold title and crowned tile").toBeGreaterThan(before.showcase + 10);
  // A call to people scrolling past takes the spot; the ticker stays.
  await page.evaluate(() => {
    (window as any).__lab.hook(true);
    (window as any).__lab.frame(5);
    (window as any).__lab.perks(false);
    (window as any).__lab.hook(false);
    (window as any).__lab.frame(7);
  });
  expect(await showcase(), "showcase taken down").toBeLessThanOrEqual(before.showcase + 3);
  expect(await tickerUp(), "the support line is still up").toBeGreaterThan(before.tickerUp + 6);
  await page.evaluate(() => {
    (window as any).__lab.ticker(false);
    (window as any).__lab.frame(9);
  });
  expect(await tickerUp(), "the support line taken down").toBeLessThanOrEqual(before.tickerUp + 2);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
});

test("up next rests on the moment stage, and a goal almost reached takes it over", async ({ page }) => {
  const count = async (x0: number, x1: number, y0: number, y1: number, match: (rgba: Rgba) => boolean) => {
    let n = 0;
    for (let y = y0; y <= y1; y += 6) for (let x = x0; x <= x1; x += 8) if (match(await probe(page, x, y))) n++;
    return n;
  };
  // The yellow of up next's sheet around its clock, left on the stage card, and pink across the stage for the likes goal.
  const yellow = ([r, g, b]: Rgba) => r > 200 && g > 170 && b < 90;
  const pink = ([r, g, b]: Rgba) => r > 200 && r - g > 50 && b > 90;
  const ring = () => count(245, 330, 735, 818, yellow);
  const stage = () => count(130, 950, 780, 824, pink);
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    await lab.ready();
    lab.frame(2);
  });
  const before = { ring: await ring(), stage: await stage() };
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "schedule", items: [{ kind: "game", title: "Quiz: futebol", inMs: 154_000 }] });
    lab.frame(3.5);
  });
  expect(await ring(), "up next's sheet on the stage").toBeGreaterThan(before.ring + 4);
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.apply({ t: "goals", goals: [{ kind: "likes", value: 4_420, target: 5_000, level: 2 }] });
    lab.room("fill", "baile");
    lab.frame(5);
  });
  expect(await stage(), "what the room is about to unlock, across the stage").toBeGreaterThan(before.stage + 20);
  expect(await ring(), "up next steps aside").toBeLessThanOrEqual(before.ring + 2);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
});

test("during a game the side panels fold to fit above the board, and up next moves atop them", async ({ page }) => {
  const gold = ([r, g, b]: Rgba) => r > 180 && g > 140 && b < 140;
  const count = async (x0: number, x1: number, y0: number, y1: number, match: (rgba: Rgba) => boolean) => {
    let n = 0;
    for (let y = y0; y <= y1; y += 6) for (let x = x0; x <= x1; x += 10) if (match(await probe(page, x, y))) n++;
    return n;
  };
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    await lab.ready();
    lab.hud(true);
    lab.goals(true);
    lab.ticker(true);
    lab.frame(3);
  });
  // At rest the top gifter's row leads the kings card, right under the chips.
  expect(await count(60, 340, 236, 290, gold), "the crown's row at rest").toBeGreaterThan(3);
  await page.evaluate(() => {
    (window as any).__lab.scene("trivia");
    (window as any).__lab.frame(6);
  });
  // In a game: up next is a pill at the column's top, the kings fold to one line each under it, all above the board.
  expect(await count(60, 410, 314, 356, gold), "the crown's row, folded under up next").toBeGreaterThan(3);
  expect(await count(60, 420, 442, 454, gold), "nothing gold past the board's edge").toBe(0);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
});

test("the stage recovers from a lost GPU context", async ({ page }) => {
  await page.evaluate(() => (window as any).__lab.frame(2));
  expect(brightness(await probe(page, 540, 410))).toBeGreaterThan(300);
  await page.evaluate(async () => {
    const ext = (window as any).__lab.loseContext();
    await new Promise((r) => setTimeout(r, 100));
    ext.restoreContext();
    await new Promise((r) => setTimeout(r, 300));
    (window as any).__lab.frame(3);
  });
  expect(brightness(await probe(page, 540, 410))).toBeGreaterThan(300);
  const telemetry = await page.evaluate(() => (window as any).__lab.telemetry());
  expect(telemetry.error).toBeNull();
});

test("broadcast capture reads the stage back as I420, top row first", async ({ page }) => {
  const W = 360;
  const H = 640;
  const result = await page.evaluate(
    async ([w, h]) => {
      const lab = (window as any).__lab;
      const frames: Uint8Array[] = [];
      const stop = lab.engine.startCapture({ width: w, height: h, onFrame: (f: Uint8Array) => frames.push(f.slice()) });
      // Readback is asynchronous: frames arrive a few draws later.
      for (let i = 0; i < 60 && frames.length < 3; i++) {
        lab.frame(2 + i / 30);
        await new Promise((r) => setTimeout(r, 15));
      }
      const stats = lab.engine.captureStats();
      stop();
      const frame = frames.at(-1)!;
      // Mean luma of an 8x8 block centred on a stage point (1080x1920 coordinates, y down).
      const luma = (sx: number, sy: number) => {
        const cx = Math.round((sx / 1080) * w);
        const cy = Math.round((sy / 1920) * h);
        let sum = 0;
        for (let y = cy - 4; y < cy + 4; y++) for (let x = cx - 4; x < cx + 4; x++) sum += frame[y * w + x]!;
        return sum / 64;
      };
      let [yMin, yMax, cMin, cMax] = [255, 0, 255, 0];
      for (let i = 0; i < w * h; i++) [yMin, yMax] = [Math.min(yMin, frame[i]!), Math.max(yMax, frame[i]!)];
      for (let i = w * h; i < frame.length; i++) [cMin, cMax] = [Math.min(cMin, frame[i]!), Math.max(cMax, frame[i]!)];
      return { count: frames.length, bytes: frame.length, orb: luma(540, 410), below: luma(540, 1920 - 410), yMin, yMax, cMin, cMax, stats };
    },
    [W, H] as const,
  );
  expect(result.count, "frames delivered").toBeGreaterThanOrEqual(3);
  expect(result.bytes).toBe(W * H * 1.5);
  // BT.709 limited range: luma 16-235, chroma 16-240.
  expect(result.yMin).toBeGreaterThanOrEqual(16);
  expect(result.yMax).toBeLessThanOrEqual(235);
  expect(result.cMin).toBeGreaterThanOrEqual(16);
  expect(result.cMax).toBeLessThanOrEqual(240);
  // The orb sits in the upper half; flipped rows would put it in the lower half.
  expect(result.orb - result.below, `orb ${result.orb} vs mirrored ${result.below}`).toBeGreaterThan(40);
  expect(result.stats.frames).toBeGreaterThanOrEqual(3);
  // Stopping hands drawing back to the canvas.
  await page.evaluate(() => (window as any).__lab.frame(5));
  expect(brightness(await probe(page, 540, 410))).toBeGreaterThan(300);
});

test("a gift paints the wall and takes the title, and both come off when it ends", async ({ page }) => {
  await page.goto("http://localhost:5199/lab.html?clock=manual&bare");
  const wall = () =>
    page.evaluate(() => {
      const gl = (document.getElementById("stage") as HTMLCanvasElement).getContext("webgl2")!;
      // A strip near the bottom of the wall, clear of every card.
      let red = 0;
      let blue = 0;
      const w = gl.drawingBufferWidth;
      const h = Math.round(gl.drawingBufferHeight * 0.06);
      const strip = new Uint8Array(w * h * 4);
      gl.readPixels(0, Math.round(gl.drawingBufferHeight * 0.02), w, h, gl.RGBA, gl.UNSIGNED_BYTE, strip);
      for (let i = 0; i < strip.length; i += 4) {
        red += strip[i]!;
        blue += strip[i + 2]!;
      }
      return { red, blue };
    });
  await page.evaluate(async () => {
    const lab = (window as any).__lab;
    await lab.fontsReady();
    await lab.ready();
    lab.frame(2);
  });
  const before = await wall();
  expect(before.red, "the wall starts vermilion").toBeGreaterThan(before.blue * 1.5);
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.powers({ paint: { kind: "azul", by: "duda", leftMs: 4_000 }, title: { by: "duda", leftMs: 4_000 }, legends: [] });
    lab.frame(5);
  });
  const painted = await wall();
  expect(painted.blue, "the wall is blue").toBeGreaterThan(painted.red * 1.5);
  // The server went quiet: the paint still ends on time.
  await page.evaluate(() => (window as any).__lab.frame(10));
  const after = await wall();
  expect(after.red, "back to vermilion").toBeGreaterThan(after.blue * 1.5);
});

test("the host can put a viewer's message under the character, and a vote of its own beside it", async ({ page }) => {
  await page.evaluate(() => (window as any).__lab.frame(2));
  const yellow = ([r, g, b]: Rgba) => r > 200 && g > 150 && b < 120;
  const votes = async () => {
    let n = 0;
    for (let y = 170; y <= 480; y += 12) for (let x = 60; x <= 330; x += 12) if (yellow(await probe(page, x, y))) n++;
    return n;
  };
  const before = await votes();
  await page.evaluate(() => {
    const lab = (window as any).__lab;
    lab.message();
    lab.hostVote();
    lab.frame(3.5);
  });
  await page.locator("canvas").first().screenshot({ path: "test-results/stage-pictures/host-controls.png" });
  expect(await votes(), "the vote's yellow sheet").toBeGreaterThan(before + 20);
  expect((await page.evaluate(() => (window as any).__lab.telemetry())).error).toBeNull();
});
