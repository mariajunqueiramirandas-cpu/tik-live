import type { GiftPowers, Outfit } from "@tik-live/shared";
import { Spring, SPRINGS } from "../anim/spring";
import { BADGE, drawNameBadge, drawOutfit, OUTFIT_BOX } from "../text/outfits";
import { TextSprite } from "../text/sprites";
import type { CharacterLayer, Move } from "./character";
import type { FxLayer } from "./fx";
import { hueRgb } from "./hype";
import type { Frame, Layer, StageContext } from "./layer";

const CONFETTI_EVERY_S = 5;
const DANCE_EVERY_S = 2.6;
const DANCE: readonly Move[] = ["jump", "shake", "spin"];

/**
 * What gifts put on the host and the stage for a while (ADR-0054): the
 * clothes, the name badge, and the party's lights and dancing. Part of the
 * effects chunk; updates after the effects, whose lights it turns up.
 */
export class PowersLayer implements Layer {
  private readonly clothes: TextSprite;
  private readonly badge: TextSprite;
  private outfit: Outfit | null = null;
  private outfitUntil = -1;
  private nick = "";
  private nickUntil = -1;
  private partyUntil = -1;
  private paidParty = false;
  private nextConfetti = 0;
  private nextDance = 0;
  private step = 0;
  private readonly lights = new Spring(0, SPRINGS.gentle);
  private readonly tint: [number, number, number] = [0, 0, 0];
  /** Who last had the party, the title and the plaque, so only news gets a banner. */
  private seen = { party: "", title: "", legend: "" };

  constructor(
    private readonly ctx: StageContext,
    private readonly character: CharacterLayer,
    private readonly fx: FxLayer,
  ) {
    this.clothes = new TextSprite(ctx.gl);
    this.badge = new TextSprite(ctx.gl);
  }

  /** `fresh` is off for a stage that just connected: it joins what's on without announcing it. */
  set(powers: GiftPowers | null, now: number, scale: number, fresh: boolean): void {
    const { outfit, nick, party, title } = powers ?? {};
    if (outfit && outfit.kind !== this.outfit) {
      this.outfit = outfit.kind;
      this.paintOutfit(scale);
      // Dropped on from above.
      this.clothes.opacity.snap(1);
      this.clothes.offsetY.snap(-260);
      this.clothes.offsetY.target = 0;
      this.character.kick(-3);
    }
    this.outfitUntil = outfit ? now + outfit.leftMs / 1000 : -1;
    if (nick && nick.text !== this.nick) {
      this.nick = nick.text;
      this.paintBadge(scale);
      this.badge.pop(1.7);
      this.character.kick(-2);
    }
    this.nickUntil = nick ? now + nick.leftMs / 1000 : -1;

    const seen = { party: party ? `${party.by}/${party.room}` : "", title: title?.by ?? "", legend: powers?.legends[0] ?? "" };
    if (party && seen.party !== this.seen.party) {
      this.nextConfetti = now;
      this.nextDance = now + 0.6;
      if (fresh) this.fx.announce(party.room ? "BAILE DA GALERA" : party.by, party.room ? `valeu, ${party.by}!` : "abriu o baile!", now);
    } else if (title && seen.title !== this.seen.title && fresh) this.fx.announce(title.by, "tomou conta da live!", now);
    if (seen.legend && seen.legend !== this.seen.legend && fresh) this.fx.announce(seen.legend, "virou lenda da live!", now);
    this.seen = seen;
    this.partyUntil = party ? now + party.leftMs / 1000 : -1;
    this.paidParty = party ? !party.room : this.paidParty;
  }

  update(dt: number, f: Frame): void {
    const t = f.t;
    this.clothes.opacity.target = t < this.outfitUntil ? 1 : 0;
    if (t >= this.outfitUntil && this.clothes.opacity.value < 0.01) this.outfit = null;
    // Over the body as it moves; a voice-only host wears it over the middle of its line.
    const orb = f.orbAlpha > 0.5;
    const k = (orb ? f.orbR : f.restR * 0.7) / 100;
    const c = this.clothes;
    c.width = OUTFIT_BOX.width * k;
    c.height = OUTFIT_BOX.height * k;
    c.x = f.orbX - OUTFIT_BOX.x * k;
    c.y = f.orbY - OUTFIT_BOX.y * k;
    c.update(dt, t);

    const b = this.badge;
    b.opacity.target = t < this.nickUntil ? 1 : 0;
    if (t >= this.nickUntil && b.opacity.value < 0.01) this.nick = "";
    const s = f.restR / 165;
    b.width = BADGE.width * s;
    b.height = BADGE.height * s;
    b.x = f.orbX - b.width / 2;
    b.y = f.orbY + f.restR * 0.6;
    b.update(dt, t);

    const on = t < this.partyUntil;
    this.lights.target = on ? 1 : 0;
    this.lights.step(dt);
    const level = Math.max(0, Math.min(1, this.lights.value));
    if (level > 0.01) {
      f.party = Math.max(f.party, level);
      f.ledRun = Math.max(f.ledRun, 9);
      f.ledLevel = Math.max(f.ledLevel, 0.5 + 0.5 * level);
      if (this.paidParty) f.gold = Math.max(f.gold, level * 0.85);
      const wheel = hueRgb(t * 0.35, this.tint);
      for (let i = 0; i < 3; i++) f.led[i] = (f.led[i] as number) + ((wheel[i] as number) - (f.led[i] as number)) * level;
      // The cones keep a beat of their own when no music does.
      if (f.bass < 0.05) f.push += level * 0.5 * Math.max(0, Math.sin(t * 13.6)) ** 6;
    }
    // Not over a game's question: there the party is only its lights.
    if (!on || f.game > 0.5) return;
    if (t >= this.nextConfetti) {
      this.nextConfetti = t + CONFETTI_EVERY_S;
      this.fx.play("confetti", this.paidParty ? 1.2 : 0.8, t);
    }
    if (t >= this.nextDance) {
      this.nextDance = t + DANCE_EVERY_S;
      this.character.move(DANCE[this.step++ % DANCE.length] as Move, t, 0.6);
    }
  }

  draw(): void {
    this.ctx.drawSprite(this.clothes);
    this.ctx.drawSprite(this.badge);
  }

  repaint(scale: number): void {
    if (this.outfit) this.paintOutfit(scale);
    if (this.nick) this.paintBadge(scale);
  }

  private paintOutfit(scale: number): void {
    const { outfit } = this;
    // Painted at the size of the host at rest, a little over for its breathing.
    if (outfit) this.clothes.draw(OUTFIT_BOX.width, OUTFIT_BOX.height, scale * 1.8, (ctx) => drawOutfit(ctx, outfit));
  }

  private paintBadge(scale: number): void {
    this.badge.draw(BADGE.width, BADGE.height, scale, (ctx) => drawNameBadge(ctx, this.nick));
  }
}
