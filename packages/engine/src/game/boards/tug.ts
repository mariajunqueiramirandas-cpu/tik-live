import { BLACK, type Canvas2D, halftone, paper, PINK, RED, setLine, SKY, WHITE, YELLOW } from "../../text/kit";
import { blockHeight, Board, BOTTOM, CENTER, LEFT, noun, setLines, TOP } from "../board";
import { formatCount, ropePosition, type RoundScene } from "../model";
import { foot, footer, stamp } from "./common";

type Tug = Extract<RoundScene, { kind: "tug" }>;

const INKS = [PINK, SKY] as const;
const Y = TOP + 2;
const H = BOTTOM + 6 - Y;
const ROPE_Y = Y + H * 0.7;

/**
 * Tug of war: two territories and a rope. The border is the score: it moves
 * with every pull, and the team that wins takes the whole ground.
 */
export function tug(b: Board, scene: Tug): void {
  const reveal = scene.phase === "reveal";
  const rope = b.value("rope", ropePosition(scene.rope), 46, 9);
  const won = scene.winner;
  // -1 (team 1 took it all) puts the border at the right edge: the winner's ground grows.
  const edge = () => {
    const open = 1 - Math.max(0.2, Math.min(0.8, rope.value));
    if (!reveal || won === null) return 1080 * open;
    const k = Math.min(1, Math.max(0, (b.now - b.since("reveal") - 0.25) / 0.4));
    return 1080 * (open + ((won === 0 ? 1.06 : -0.06) - open) * k * k);
  };
  const strain = (t: number) => (reveal ? 0 : Math.sin(t * 9) * 3 + Math.sin(t * 23) * 2);
  INKS.forEach((ink, i) => {
    b.print1(0, Y, 1080, H, (ctx) => {
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, 1080, H);
      halftone(ctx, 0, 0, 1080, H, "rgba(0,0,0,0.2)", 0.3, 1.2, 15);
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, 0, 1080, 7);
      ctx.fillRect(0, H - 7, 1080, 7);
    }, {
      at: 0.02,
      enter: i === 0 ? "left" : "right",
      move: (p, t) => {
        const x = Math.max(0, Math.min(1, (edge() + strain(t)) / 1080));
        if (i === 0) p.x1 = x;
        else p.x0 = x;
      },
    }, 0);
  });
  b.print1(CENTER - 14, Y, 28, H, (ctx) => paper(ctx, 0, 0, 28, H, WHITE, { torn: true, seed: 23, flat: true }), { at: 0.35, enter: "drop", weight: 0, move: (p, t) => void (p.dx = edge() + strain(t) - CENTER) });
  scene.teams.forEach((team, i) => {
    const cx = i === 0 ? LEFT + 210 : 1080 - LEFT - 210;
    const name = b.fit(team.name.toUpperCase(), 330, 2, [62, 56, 50, 44, 40, 36, 32], "fat");
    const nh = blockHeight(name, 1.08) + 26;
    const out = (p: { alpha: number }, t: number) => {
      if (reveal && won !== null) p.alpha *= 1 - Math.min(1, Math.max(0, (t - b.since("reveal") - 0.2) / 0.2));
    };
    b.print1(cx - 200, Y + 26, 400, nh, (ctx) => {
      paper(ctx, 0, 0, 400, nh, WHITE, { seed: 70 + i });
      setLines(ctx, name, i === 0 ? 226 : 174, 12, BLACK, { face: "fat", lineHeight: 1.08 });
    }, { at: 0.2 + i * 0.08, enter: i === 0 ? "left" : "right", rot: i === 0 ? -0.02 : 0.02, move: out });
    b.print1(i === 0 ? LEFT - 6 : 1080 - LEFT - 78, Y + 8, 84, 84, (ctx) => {
      ctx.fillStyle = BLACK;
      ctx.beginPath();
      ctx.arc(42, 42, 40, 0, Math.PI * 2);
      ctx.fill();
      setLine(ctx, String(i + 1), 18, 20, 48, 44, YELLOW, "fat");
    }, { at: 0.35 + i * 0.08, enter: "pop", move: out });
    const count = b.label(`pulls${i}`);
    b.live(`pulls${i}`, cx, Y + 26 + nh + 62, 0.5, {
      at: 0.4,
      enter: "pop",
      move: (p, t) => {
        const hit = Math.exp(-(t - count.changedAt) * 8);
        p.sx *= 1 + 0.2 * hit;
        p.sy *= 1 + 0.2 * hit;
        out(p, t);
      },
    });
    b.live(`crew${i}`, cx, Y + 26 + nh + 134, 0.5, { at: 0.45, enter: "pop", move: out });
  });
  // The rope runs off both sides, its flag over the border, and everyone hangs on.
  const pull = (p: { dx: number; dy: number }, t: number) => {
    p.dx += edge() + strain(t) * 2.2 - CENTER;
    p.dy += reveal ? 0 : Math.sin(t * 17) * 2;
  };
  b.print1(CENTER - 1100, ROPE_Y - 22, 2200 / 2, 44, (ctx) => braid(ctx, 1100, 44), { at: 0.25, enter: "left", move: pull }, 8);
  b.print1(CENTER, ROPE_Y - 22, 2200 / 2, 44, (ctx) => braid(ctx, 1100, 44), { at: 0.25, enter: "right", move: pull }, 8);
  for (let i = 0; i < 2; i++)
    for (let k = 0; k < 3; k++) {
      const side = i === 0 ? -1 : 1;
      const x = CENTER + side * (150 + k * 122);
      const skin = ["#8D5524", "#F1C27D", "#5C3317", "#E0AC69", "#C68642", "#FFDBAC"][(i * 3 + k) % 6] as string;
      b.print1(x - 62, ROPE_Y - 62, 124, 132, (ctx) => fist(ctx, 124, skin, INKS[i] as string, side), {
        at: 0.4 + k * 0.06,
        enter: i === 0 ? "left" : "right",
        move: (p, t, age) => {
          pull(p, t);
          // Heave, one after the other.
          p.dx += side * Math.max(0, Math.sin(t * 5 - k * 0.8 + i)) * 11;
          p.turn += Math.sin(age * 5 - k * 0.8) * 0.05;
        },
      });
    }
  b.print1(CENTER - 40, ROPE_Y - 34, 80, 116, (ctx) => {
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 7;
    ctx.lineJoin = "round";
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(14, 40);
    ctx.lineTo(66, 40);
    ctx.lineTo(72, 112);
    ctx.lineTo(40, 88);
    ctx.lineTo(8, 112);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(8, 6, 64, 52);
    ctx.fill();
    ctx.stroke();
  }, { at: 0.55, enter: "slam", weight: 0.8, move: (p, t) => {
    pull(p, t);
    p.turn += Math.sin(t * 6) * 0.05;
  } });
  if (reveal) {
    const winner = won === null ? undefined : scene.teams[won];
    if (winner) {
      const name = b.fit(winner.name.toUpperCase(), 860, 2, [150, 134, 118, 104, 92, 82, 72, 62], "fat");
      const h = blockHeight(name, 1.02) + 118;
      b.print1(CENTER - 470, Y + 26, 940, h, (ctx) => {
        paper(ctx, 0, 0, 940, h, YELLOW, { torn: true, seed: 26, lift: 9 });
        setLines(ctx, name, 470, 20, BLACK, { face: "fat", lineHeight: 1.02 });
        setLine(ctx, "GANHOU O CABO DE GUERRA", 170, h - 78, 600, 42, RED, "slim");
      }, { since: b.since("reveal"), at: 0.62, enter: "slam", rot: -0.025, weight: 2.4 }, 24);
    } else stamp(b, "EMPATE!", CENTER, Y + 200, 640, 190, BLACK, 0.4, -0.05, 1.6);
  }
  foot(b);
}

function braid(ctx: Canvas2D, w: number, h: number): void {
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#E3B878";
  ctx.fillRect(0, 6, w, h - 12);
  ctx.strokeStyle = "#8A5A2B";
  ctx.lineWidth = 6;
  for (let x = -20; x < w + 20; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, h - 7);
    ctx.quadraticCurveTo(x + 8, h / 2, x + 26, 7);
    ctx.stroke();
  }
}

/** A fist on the rope, with a sleeve in the team's color. */
function fist(ctx: Canvas2D, w: number, skin: string, sleeve: string, side: number): void {
  ctx.save();
  if (side > 0) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.strokeStyle = BLACK;
  ctx.lineWidth = 8;
  ctx.lineJoin = "round";
  // Sleeve, coming up from below.
  ctx.fillStyle = sleeve;
  ctx.beginPath();
  ctx.moveTo(6, 128);
  ctx.lineTo(30, 86);
  ctx.lineTo(84, 104);
  ctx.lineTo(74, 128);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.moveTo(26, 96);
  ctx.quadraticCurveTo(12, 60, 26, 36);
  ctx.quadraticCurveTo(60, 14, 98, 30);
  ctx.quadraticCurveTo(114, 66, 98, 98);
  ctx.quadraticCurveTo(62, 114, 26, 96);
  ctx.fill();
  ctx.stroke();
  // Fingers over the rope.
  ctx.lineWidth = 6;
  for (let i = 1; i < 4; i++) {
    const x = 26 + i * 18;
    ctx.beginPath();
    ctx.moveTo(x, 32);
    ctx.quadraticCurveTo(x + 6, 60, x, 88);
    ctx.stroke();
  }
  ctx.restore();
}

export function tugLive(b: Board, scene: Tug): void {
  b.value("rope").target = ropePosition(scene.rope);
  scene.teams.forEach((team, i) => {
    b.say(`pulls${i}`, formatCount(team.pulls), "", { size: 92, face: "fat", ink: WHITE, edge: 18, maxWidth: 430 });
    b.say(`crew${i}`, `${formatCount(team.members)} ${noun(team.members, "jogador", "jogadores")}`, "", { size: 40, ink: BLACK, maxWidth: 420 });
  });
  if (scene.phase === "open") footer(b, "DIGITE 1 OU 2", "   e curte pra puxar");
  else if (scene.winner === null) footer(b, "NINGUÉM ARREDOU O PÉ", "");
  else footer(b, scene.mvp ? `${scene.mvp.toUpperCase()} PUXOU MAIS` : "O TIME TODO PONTUA", scene.mvp ? "   o time todo pontua" : "");
}

