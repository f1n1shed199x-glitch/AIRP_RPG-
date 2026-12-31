import { ParticleRecipe } from '@airp/schema';

interface Particle {
  x: number;
  y: number;
  phase: number;
  speedMul: number;
  color: string;
}

export class EnvironmentParticles {
  private recipeId: string | null = null;
  private particles: Particle[] = [];

  public syncRecipe(recipe: ParticleRecipe | undefined, viewW: number, viewH: number) {
    if (!recipe) {
      this.recipeId = null;
      this.particles = [];
      return;
    }
    if (this.recipeId === recipe.id && this.particles.length === recipe.density) return;

    this.recipeId = recipe.id;
    this.particles = [];
    for (let i = 0; i < recipe.density; i++) {
      this.particles.push({
        x: Math.random() * Math.max(320, viewW),
        y: Math.random() * Math.max(240, viewH),
        phase: Math.random() * Math.PI * 2,
        speedMul: 0.7 + Math.random() * 0.65,
        color:
          recipe.secondaryColor && Math.random() > 0.55
            ? recipe.secondaryColor
            : recipe.color,
      });
    }
  }

  public tickAndDraw(
    ctx: CanvasRenderingContext2D,
    recipe: ParticleRecipe | undefined,
    dt: number,
    viewW: number,
    viewH: number
  ) {
    if (!recipe) return;
    this.syncRecipe(recipe, viewW, viewH);

    ctx.save();
    for (const p of this.particles) {
      p.phase += dt * 2.4;
      const sway =
        recipe.kind === 'rain'
          ? 0
          : Math.sin(p.phase) * (recipe.kind === 'fireflies' || recipe.kind === 'candle_sparks' ? 14 : 18);

      p.x += (recipe.speedX + sway) * dt * p.speedMul;
      p.y += recipe.speedY * dt * p.speedMul;

      if (p.x < -12) p.x = viewW + 10;
      if (p.x > viewW + 12) p.x = -10;
      if (p.y < -12) p.y = viewH + 10;
      if (p.y > viewH + 12) p.y = -10;

      const pulse =
        recipe.kind === 'fireflies' || recipe.kind === 'stardust' || recipe.kind === 'candle_sparks'
          ? 0.45 + 0.55 * Math.abs(Math.sin(p.phase))
          : 1;

      ctx.globalAlpha = recipe.opacity * pulse;
      ctx.fillStyle = p.color;

      if (recipe.kind === 'rain') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, recipe.size * 0.6);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + recipe.speedX * 0.04, p.y + recipe.speedY * 0.05);
        ctx.stroke();
      } else if (recipe.kind === 'fireflies' || recipe.kind === 'candle_sparks') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, recipe.size * 1.6, 0, Math.PI * 2);
        ctx.globalAlpha = recipe.opacity * pulse * 0.25;
        ctx.fill();
        ctx.globalAlpha = recipe.opacity * pulse;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), recipe.size, recipe.size);
      } else {
        ctx.fillRect(Math.round(p.x), Math.round(p.y), recipe.size, recipe.size);
      }
    }
    ctx.restore();
  }
}
