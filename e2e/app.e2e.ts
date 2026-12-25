import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

/** Fails the test on any page error or console error (except expected network noise). */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/Failed to load resource/.test(msg.text())) problems.push(`console: ${msg.text()}`);
  });
  return problems;
}

test("the landing page is prerendered and the demo runs", async ({ page, request }) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain("Um apresentador que nunca sai do ar.");
  expect(html).toContain('id="lantern-prices"');
  expect(html).not.toContain("{{price:");

  const problems = watchConsole(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Um apresentador que nunca sai do ar.");
  await expect(page.locator(".phone-canvas")).toHaveAttribute("data-ready", "true");
  // The demo controls use the local stage and chat without sending a real gift.
  await page.getByRole("link", { name: "Ver demonstração" }).click();
  await expect(page).toHaveURL(/#demo$/);
  await page.getByRole("button", { name: "Enviar rosa" }).click();
  await expect(page.locator(".chat-line").filter({ hasText: "Você enviou Rosa" })).toBeVisible();
  await expect(page.locator(".chat-line").filter({ hasText: "Uma rosa pra mim?" })).toBeVisible();
  await page.getByRole("button", { name: "Pausar demonstração" }).click();
  await expect(page.getByText("Em pausa", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retomar demonstração" }).click();
  await expect(page.getByRole("button", { name: "Pausar demonstração" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Nova / })).toHaveAttribute("href", "/app/new?preset=nova");
  await expect(page.getByRole("heading", { name: "Preços" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("create a host, go live in practice mode, pause, resume and stop", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/app");
  await page.getByRole("link", { name: "Novo apresentador" }).first().click();
  await expect(page.getByRole("heading", { name: "Criar apresentador" })).toBeVisible();
  await page.getByRole("radio", { name: /Pip/ }).click();
  await page.getByLabel("Nome").fill("E2E Pip");
  await page.getByRole("button", { name: "Criar apresentador" }).click();

  await expect(page).toHaveURL(/\/app\/hosts\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Pip" })).toBeVisible();
  await expect(page.getByText("E2E Pip está fora do ar")).toBeVisible();

  await page.getByRole("button", { name: "Entrar ao vivo" }).first().click();
  await expect(page.getByText("Ao vivo", { exact: true }).first()).toBeVisible();
  // Desktop tools share a row across the studio, then stack on a phone.
  const segments = page.getByRole("heading", { name: "Quadro", exact: true });
  const games = page.getByRole("heading", { name: "Jogos", exact: true });
  await expect(games).toBeVisible();
  await expect(segments).toBeVisible();
  const desktopSegments = (await segments.boundingBox())!;
  const desktopGames = (await games.boundingBox())!;
  expect(desktopGames.x).toBeGreaterThan(desktopSegments.x + desktopSegments.width);
  expect(Math.abs(desktopGames.y - desktopSegments.y)).toBeLessThan(5);
  // The scripted host speaks; its lines show up in the room.
  const room = page.getByRole("log");
  await expect(room.getByText("E2E Pip", { exact: true }).first()).toBeVisible({ timeout: 20_000 });

  // On a phone the studio never scrolls sideways (the health row scrolls on its own).
  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect((await games.boundingBox())!.y).toBeGreaterThan((await segments.boundingBox())!.y);
  await expect(page.getByRole("button", { name: "Pausar o apresentador" })).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });

  // Kill switch: the button flips at once and the host confirms.
  await page.getByRole("button", { name: "Pausar o apresentador" }).click();
  await expect(page.getByRole("button", { name: "Retomar o apresentador" })).toBeVisible();
  await expect(page.getByText("Pausado. Nada é dito até você retomar.")).toBeVisible();
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: "Pausar o apresentador" })).toBeVisible();

  // Say something as the host.
  await page.getByLabel("Falar algo").fill("Olá do teste de ponta a ponta");
  await page.getByLabel("Falar algo").press("Enter");
  await expect(room.getByText("Olá do teste de ponta a ponta")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "Parar o apresentador" }).click();
  await expect(page.getByRole("button", { name: "Entrar ao vivo" }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("the character editor autosaves and the change sticks", async ({ page }) => {
  await page.goto("/app/new");
  await page.getByLabel("Nome").fill("Teste do editor");
  await page.getByRole("button", { name: "Criar apresentador" }).click();
  await expect(page).toHaveURL(/\/app\/hosts\/[^/]+$/);
  const url = page.url();

  await page.getByRole("link", { name: "Personagem" }).click();
  await page.getByLabel("Em uma frase").fill("uma bolinha de teste bem cuidadosa");
  await expect(page.getByRole("status").filter({ hasText: /^Salvo$/ })).toBeVisible();
  await page.getByRole("tab", { name: "Visual" }).click();
  await page.getByRole("button", { name: "Brasa" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Salvo$/ })).toBeVisible();

  await page.getByRole("tab", { name: "Roteiro" }).click();
  const segment = page.getByRole("listitem").filter({ has: page.getByLabel("Minijogo") }).first();
  await segment.getByLabel("Minijogo").selectOption("riddle");
  await segment.getByLabel("Rodadas", { exact: true }).fill("3");
  await segment.getByLabel("Tema").fill("espaço");
  await expect(segment.getByLabel("Entre as rodadas, o apresentador…")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Salvo$/ })).toBeVisible();

  // Validation messages come from the shared pt-BR error map for zod. The production bundle
  // once dropped that module (it's only a side effect), and forms fell back to English.
  const minutes = segment.getByLabel("Minutos");
  const before = await minutes.inputValue();
  await minutes.fill("500");
  await expect(segment.getByText("Use um número até 120.")).toBeVisible();
  await minutes.fill(before);
  await expect(segment.getByText("Use um número até 120.")).toHaveCount(0);

  await page.goto(`${url}/character`);
  await expect(page.getByLabel("Em uma frase")).toHaveValue("uma bolinha de teste bem cuidadosa");
  await page.getByRole("tab", { name: "Roteiro" }).click();
  const saved = page.getByRole("listitem").filter({ has: page.getByLabel("Minijogo") }).first();
  await expect(saved.getByLabel("Minijogo")).toHaveValue("riddle");
  await expect(saved.getByLabel("Rodadas", { exact: true })).toHaveValue("3");
  await expect(saved.getByLabel("Tema")).toHaveValue("espaço");
});

test("the character's profile picture downloads as a square PNG of the orb", async ({ page }) => {
  await page.goto("/app/new");
  await page.getByLabel("Nome").fill("Foto da Lua");
  await page.getByRole("button", { name: "Criar apresentador" }).click();
  await expect(page).toHaveURL(/\/app\/hosts\/[^/]+$/);
  await page.getByRole("link", { name: "Personagem" }).click();
  await page.getByRole("tab", { name: "Visual" }).click();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Baixar foto de perfil" }).click()]);
  // Named after the character (the preset's, here), not the channel.
  expect(download.suggestedFilename()).toMatch(/^[a-z0-9-]+-foto-de-perfil\.png$/);
  const png = await readFile((await download.path()) as string);
  if (process.env.PORTRAIT_OUT) await writeFile(process.env.PORTRAIT_OUT, png);
  // PNG signature, then the IHDR chunk's width and height.
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1080]);

  // The orb fills the middle (bright), in its speaker; the corners are the wall's paint (a strong color, darker than the orb).
  const { center, corner, paint } = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)];
    const sum = (rgb: number[]) => rgb.reduce((a, b) => a + b, 0);
    const wall = at(10, 10);
    return { center: sum(at(400, 380)), corner: sum(wall), paint: Math.max(...wall) - Math.min(...wall) };
  }, [...png]);
  expect(center).toBeGreaterThan(450);
  expect(corner).toBeLessThan(center - 80);
  expect(paint).toBeGreaterThan(60);

  // A voice-only host has no character to picture.
  await page.getByRole("radio", { name: "Só voz" }).click();
  await expect(page.getByRole("button", { name: "Baixar foto de perfil" })).toHaveCount(0);
});

test("the stage page renders and connects", async ({ page, request }) => {
  const created = await request.post("/api/channels", { data: { name: "Teste do palco" }, headers: { origin: "http://localhost:8099" } });
  expect(created.ok()).toBe(true);
  const { channel } = (await created.json()) as { channel: { stageUrl: string } };
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 540, height: 960 });
  await page.goto(channel.stageUrl);
  await expect(page.locator("#stage")).toBeVisible();
  await expect(page.locator("#notice")).toBeHidden();
  const pixel = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) =>
        requestAnimationFrame(() => {
          const canvas = document.getElementById("stage") as HTMLCanvasElement;
          const gl = canvas.getContext("webgl2")!;
          const out = new Uint8Array(4);
          gl.readPixels(canvas.width / 2, Math.round(canvas.height * (1 - 504 / 1920)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
          resolve([...out]);
        }),
      ),
  );
  // The middle of the character (y 504 of 1920, ORB in the engine's character.ts): bright, not background.
  expect(pixel[0]! + pixel[1]! + pixel[2]!).toBeGreaterThan(200);
  expect(problems).toEqual([]);
});

test("the studio reloads the stage in OBS", async ({ page, context, request }) => {
  const created = await request.post("/api/channels", { data: { name: "Recarregar" }, headers: { origin: "http://localhost:8099" } });
  const { channel } = (await created.json()) as { channel: { id: string; stageUrl: string } };
  const stage = await context.newPage();
  await stage.goto(channel.stageUrl);
  await expect(stage.locator("#stage")).toBeVisible();

  await page.goto(`/app/hosts/${channel.id}`);
  const reload = page.getByRole("button", { name: "Recarregar palco no OBS" });
  await expect(reload).toBeEnabled();
  const reloaded = stage.waitForEvent("load");
  await reload.click();
  await expect(page.getByText("Palco recarregado no OBS", { exact: true })).toBeVisible();
  await reloaded;
  await expect(stage.locator("#stage")).toBeVisible();
  await stage.close();
});

test("the music's volume changes during the live, and is saved", async ({ page, request }) => {
  const problems = watchConsole(page);
  const headers = { origin: "http://localhost:8099" };
  const created = await request.post("/api/channels", { data: { name: "Volume" }, headers });
  const { channel } = (await created.json()) as { channel: { id: string } };
  await request.post(`/api/channels/${channel.id}/start`, { headers });
  const saved = async () => ((await (await request.get(`/api/channels/${channel.id}`)).json()) as { channel: { persona: { sound?: { volume?: number } } } }).channel.persona.sound?.volume;

  await page.goto(`/app/hosts/${channel.id}`);
  const slider = page.getByRole("slider", { name: "Volume da música, em porcentagem" });
  await expect(slider).toHaveAttribute("aria-valuenow", "50");
  await slider.press("ArrowLeft");
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuenow", "40");
  await expect(page.getByText("Volume da música: 40%")).toBeVisible();
  await expect.poll(saved).toBe(40);

  await page.goto(`/app/hosts/${channel.id}/character?tab=voice`);
  await expect(page.getByRole("slider", { name: "Volume da música, em porcentagem" })).toHaveAttribute("aria-valuenow", "40");
  await request.post(`/api/channels/${channel.id}/stop`, { headers });
  expect(problems).toEqual([]);
});

test("unknown stage links explain themselves", async ({ request }) => {
  const res = await request.get("/s/not-a-real-key");
  expect(res.status()).toBe(404);
  expect(await res.text()).toContain("Copie o link atual no painel");
});

test("browse templates and start a host with the selected character on mobile", async ({ page }) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Recolher menu" }).click();
  await page.getByRole("button", { name: "Expandir menu" }).click();
  await page.getByRole("button", { name: "Atalhos de teclado" }).click();
  await expect(page.getByRole("dialog")).toContainText("Pular fala");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await page.getByRole("link", { name: "Modelos", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Modelos");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("main img")).toHaveCount(9);
  await expect.poll(() => page.locator("main img").evaluateAll((images) =>
    images.every((img) => (img as HTMLImageElement).naturalWidth > 0),
  )).toBe(true);
  await page.getByRole("link", { name: /^Lumi / }).click();
  await expect(page.getByRole("radio", { name: "Lumi" })).toBeChecked();
  await expect(page.getByLabel("Nome")).toHaveValue("Lumi");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("link", { name: "Cancelar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Visão geral");
});

test("the Christmas switch updates the character preview and survives a reload", async ({ page, request }) => {
  const created = await request.post("/api/channels", {
    data: { name: "Noel", timezone: "America/Sao_Paulo" },
    headers: { origin: "http://localhost:8099" },
  });
  expect(created.ok()).toBe(true);
  const { channel } = await created.json();
  // It's already the 26th in UTC, still Christmas in São Paulo.
  await page.clock.setFixedTime(new Date("2026-12-26T01:00:00Z"));
  await page.goto(`/app/hosts/${channel.id}/character?tab=look`);
  const toggle = page.getByRole("switch", { name: "Visual de Natal" });
  const preview = page.getByRole("complementary", { name: "Prévia" }).getByRole("img");
  const label = `Prévia de ${channel.persona.name}`;
  await expect(toggle).toBeChecked();
  await expect(preview).toHaveAccessibleName(`${label} com visual de Natal`);
  const saved = page.waitForResponse((res) => res.request().method() === "PATCH" && res.url().endsWith(`/api/channels/${channel.id}`));
  await toggle.click();
  await expect(preview).toHaveAccessibleName(label);
  await expect(page.getByRole("status").filter({ hasText: /^Salvo$/ })).toBeVisible();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(preview).toHaveAccessibleName(`${label} com visual de Natal`);
  await page.clock.setFixedTime(new Date("2026-12-26T03:00:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(preview).toHaveAccessibleName(label);
});
