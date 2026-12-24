import { BLACK, burstPath, type Canvas2D, fat, ORANGE, paper, RED, setLine, WHITE, YELLOW } from "../../text/kit";
import { Board, BOTTOM, CENTER, RIGHT, TOP } from "../board";
import { countOf, formatCount, type RoundScene } from "../model";
import { foot, footer, winner } from "./common";

type Potato = Extract<RoundScene, { kind: "potato" }>;

const PX = 380;
const PY = TOP + 330;
const FRIES = 16;

/**
 * Hot potato: a potato that knows what's coming. It sweats, shakes and turns
 * red with the heat, never with the real fuse. Then it's fries.
 */
export function potato(b: Board, scene: Potato): void {
  const boom = scene.phase === "reveal";
  const heat = b.value("heat", scene.heat, 30, 11);
  const jolt = (p: { dx: number; dy: number; turn: number }, t: number) => {
    const k = 1.5 + 15 * Math.max(0, heat.value) ** 1.6;
    // Jumps when it changes hands.
    const hop = Math.max(0, t - b.label("holder").changedAt);
    if (hop < 0.5) p.dy -= Math.sin((hop / 0.5) * Math.PI) * 70;
    p.dx += Math.sin(t * 31) * k;
    p.dy += Math.cos(t * 23) * k * 0.5;
    p.turn += Math.sin(t * 5) * 0.05 + Math.sin(t * 37) * 0.002 * k;
  };
  if (!boom) {
    // Steam, more as it heats.
    for (let i = 0; i < 4; i++)
      b.print1(PX - 200 + i * 118, PY - 250, 50, 110, (ctx) => {
        ctx.strokeStyle = WHITE;
        ctx.lineWidth = 15;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(25, 102);
        ctx.bezierCurveTo(-6, 72, 56, 44, 25, 10);
        ctx.stroke();
      }, {
        at: 0.5,
        move: (p, t) => {
          const k = (t * (0.6 + heat.value) + i * 0.29) % 1;
          p.dy = 60 - k * 90;
          p.alpha = Math.sin(k * Math.PI) * Math.min(1, heat.value * 2);
          p.sx = i % 2 ? 1 : -1;
          if (p.sx < 0) p.sx = 1;
        },
      });
    b.print1(PX - 230, PY - 165, 460, 350, (ctx) => body(ctx, "#D79A4B", "#B87830"), { at: 0.1, enter: "drop", weight: 1.4, move: jolt }, 20);
    b.print1(PX - 230, PY - 165, 460, 350, (ctx) => body(ctx, "#FF4B1F", "#C92409"), { at: 0.1, enter: "drop", weight: 0, move: (p, t) => {
      jolt(p, t);
      p.alpha = Math.max(0, Math.min(1, heat.value * 1.15 - 0.12));
    } }, 20);
    // Calm, worried, terrified.
    ([0, 0.34, 0.68] as const).forEach((from, i) => {
      const to = [0.34, 0.68, 9][i] as number;
      b.print1(PX - 150, PY - 90, 300, 210, (ctx) => face(ctx, i), { at: 0.1, enter: "drop", weight: 0, move: (p, t) => {
        jolt(p, t);
        p.dx += Math.sin(t * 1.7) * 7;
        if (heat.value < from && i > 0) p.alpha = 0;
        if (heat.value >= to) p.alpha = 0;
      } });
    });
    for (let i = 0; i < 3; i++)
      b.print1(PX + (i === 1 ? -205 : 165 + i * 14), PY - 120 + i * 22, 34, 50, (ctx) => {
        ctx.fillStyle = "#8FE1FF";
        ctx.strokeStyle = BLACK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(17, 4);
        ctx.quadraticCurveTo(36, 34, 17, 46);
        ctx.quadraticCurveTo(-2, 34, 17, 4);
        ctx.fill();
        ctx.stroke();
      }, {
        at: 0.6,
        move: (p, t) => {
          const k = (t * 1.4 + i * 0.37) % 1;
          p.dy = k * k * 190;
          p.dx = (i === 1 ? -1 : 1) * k * 40;
          p.alpha = heat.value > 0.3 ? 1 - k ** 3 : 0;
        },
      });
    b.live("held", 822, PY - 112, 0.5, {
      at: 0.3,
      enter: "pop",
      move: (p, t) => {
        const hit = Math.exp(-(t - b.label("held").changedAt) * 8);
        p.sx = p.sy = p.sx * (1 + 0.16 * hit);
      },
    });
  } else {
    b.print1(CENTER - 560, TOP - 30, 1120, 590, (ctx) => {
      ctx.fillStyle = RED;
      burstPath(ctx, 560, 295, 560, 330, 19, 0.3, 5);
      ctx.fill();
      ctx.fillStyle = ORANGE;
      burstPath(ctx, 560, 295, 470, 268, 17, 0.28, 9);
      ctx.fill();
      ctx.fillStyle = YELLOW;
      burstPath(ctx, 560, 295, 370, 205, 15, 0.26, 2);
      ctx.fill();
    }, { since: b.since("reveal"), enter: "pop", move: (p, _t, age) => {
      const k = 1 + 0.5 * Math.exp(-age * 9);
      p.sx = p.sx * k;
      p.sy = p.sy * k;
      p.turn += Math.sin(age * 1.4) * 0.02;
      p.flash = Math.exp(-age * 7);
    } });
    for (let i = 0; i < FRIES; i++) {
      const a = (i / FRIES) * Math.PI * 2 + 0.2;
      const speed = 620 + ((i * 137) % 260);
      const vx = Math.cos(a) * speed;
      const vy = Math.sin(a) * speed * 0.7 - 420;
      b.print1(CENTER - 15, TOP + 200, 30, 150, (ctx) => {
        ctx.fillStyle = "#FFD24A";
        ctx.strokeStyle = BLACK;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.rect(4, 4, 22, 142);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#F2A91E";
        ctx.fillRect(19, 8, 5, 134);
      }, { since: b.since("reveal"), move: (p, _t, age) => {
        p.dx = vx * age;
        p.dy = vy * age + 900 * age * age;
        p.turn = a + age * (i % 2 ? 7 : -8);
        if (age > 2.4) p.alpha = 0;
      } });
    }
    b.print1(CENTER - 400, TOP + 96, 800, 260, (ctx) => {
      ctx.save();
      ctx.lineJoin = "round";
      ctx.font = fat(250);
      const text = "BOOM!";
      const w = ctx.measureText(text).width;
      ctx.translate(400, 0);
      ctx.scale(Math.min(1, 740 / w), 1);
      ctx.lineWidth = 34;
      ctx.strokeStyle = BLACK;
      ctx.strokeText(text, -w / 2, 224);
      ctx.fillStyle = WHITE;
      ctx.fillText(text, -w / 2, 224);
      ctx.restore();
    }, { since: b.since("reveal"), at: 0.05, enter: "slam", rot: -0.05, weight: 3, move: (p, t, age) => {
      const k = Math.exp(-age * 4);
      p.dx = Math.sin(t * 60) * 16 * k;
      p.dy = Math.cos(t * 53) * 16 * k;
    } });
    winner(b, scene.exploded?.name ?? null, scene.exploded ? `perdeu ${formatCount(scene.exploded.lost)} pts` : "", 0.75, "NINGUÉM SE QUEIMOU", BOTTOM - 150);
  }
  if (!boom) {
    // Who has it: a name tag across the top.
    b.live("holder", CENTER, TOP + 44, 0.5, {
      at: 0.2,
      enter: "slam",
      move: (p, t) => {
        const hit = Math.exp(-Math.max(0, t - b.label("holder").changedAt) * 7);
        p.sx *= 1 + 0.35 * hit;
        p.sy *= 1 + 0.35 * hit;
        p.turn = -0.02 + 0.06 * hit;
      },
    });
    const w = 420;
    const h = 262;
    b.print1(RIGHT - w, PY - 40, w, h, (ctx) => {
      paper(ctx, 0, 0, w, h, WHITE, { seed: 33 });
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, 0, w, 54);
      setLine(ctx, "MAIS CORAJOSOS", 24, 13, w - 48, 28, YELLOW, "fat");
    }, { at: 0.35, enter: "right", rot: 0.02, move: (p) => void (p.alpha = b.label("brave0").empty ? 0 : p.alpha) });
    for (let i = 0; i < 3; i++) b.live(`brave${i}`, RIGHT - w + 26, PY + 48 + i * 62, 0, { at: 0.5 + i * 0.06, enter: "pop" });
  }
  foot(b);
}

function body(ctx: Canvas2D, skin: string, shade: string): void {
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(60, 190);
    ctx.bezierCurveTo(30, 90, 120, 14, 226, 24);
    ctx.bezierCurveTo(350, 4, 440, 92, 430, 186);
    ctx.bezierCurveTo(428, 290, 330, 340, 226, 326);
    ctx.bezierCurveTo(130, 344, 76, 290, 60, 190);
    ctx.closePath();
  };
  outline();
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.ellipse(250, 392, 300, 130, -0.1, 0, Math.PI * 2);
  ctx.fill();
  for (const [x, y, rx, ry] of [[120, 116, 17, 11], [352, 92, 21, 13], [384, 214, 14, 10], [104, 244, 15, 10], [300, 290, 18, 10]] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.beginPath();
  ctx.ellipse(160, 74, 54, 17, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  outline();
  ctx.lineWidth = 13;
  ctx.strokeStyle = BLACK;
  ctx.stroke();
}

function face(ctx: Canvas2D, fear: number): void {
  const eye = (x: number, r: number, pupil: number) => {
    ctx.fillStyle = WHITE;
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(x, 66, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = BLACK;
    ctx.beginPath();
    ctx.arc(x, 66, pupil, 0, Math.PI * 2);
    ctx.fill();
  };
  const r = [32, 40, 52][fear] as number;
  const pupil = [16, 13, 9][fear] as number;
  eye(86, r, pupil);
  eye(214, r, pupil);
  ctx.lineCap = "round";
  ctx.lineWidth = 11;
  ctx.strokeStyle = BLACK;
  if (fear > 0) {
    ctx.beginPath();
    ctx.moveTo(40, 22 - fear * 4);
    ctx.lineTo(98, 6);
    ctx.moveTo(260, 22 - fear * 4);
    ctx.lineTo(202, 6);
    ctx.stroke();
  }
  ctx.beginPath();
  if (fear === 0) {
    ctx.moveTo(108, 146);
    ctx.quadraticCurveTo(150, 182, 192, 146);
    ctx.stroke();
  } else if (fear === 1) {
    ctx.moveTo(100, 164);
    for (let i = 1; i <= 6; i++) ctx.lineTo(100 + i * 17, i % 2 ? 148 : 166);
    ctx.stroke();
  } else {
    ctx.ellipse(150, 162, 50, 42, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#5E0A05";
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = WHITE;
    ctx.fillRect(122, 128, 56, 15);
  }
}

/** The labels; `held` is how long the holder has had it, in whole seconds. */
export function potatoLive(b: Board, scene: Potato, held: number): void {
  b.value("heat").target = scene.phase === "open" ? scene.heat : 1;
  if (scene.phase !== "open") {
    footer(b, "", scene.exploded ? "quem largou a tempo leva os pontos" : "explodiu sozinha");
    return;
  }
  if (scene.holder) b.say("holder", scene.holder.toUpperCase(), "", { size: 76, face: "fat", ink: BLACK, paper: YELLOW, maxWidth: 940 });
  else b.say("holder", "QUEM PEGA A BATATA?", "", { size: 60, face: "fat", ink: BLACK, paper: YELLOW });
  heldLabel(b, scene.holder ? held : null);
  for (let i = 0; i < 3; i++) {
    const row = scene.leaders[i];
    if (row) b.say(`brave${i}`, row.name, `  ${row.seconds} s`, { size: 44, ink: BLACK, rest: RED, maxWidth: 370 });
    else b.label(`brave${i}`).clear();
  }
  footer(b, "DIGITE PEGA", `   ${countOf(scene.grabs, "pegada")}`);
}

export function heldLabel(b: Board, held: number | null): void {
  if (held === null) b.label("held").clear();
  else b.say("held", `${held} s`, "", { size: 112, face: "fat", ink: WHITE, edge: 20, maxWidth: 440 });
}

