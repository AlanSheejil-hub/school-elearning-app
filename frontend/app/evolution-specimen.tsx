"use client";

import { useEffect, useRef } from "react";

type Specimen = "light-moth" | "dark-moth" | "seed-finch" | "insect-finch" | "plant-finch";

function paint(ctx: CanvasRenderingContext2D, outline: string, fill: string | CanvasGradient) {
  ctx.fillStyle = fill;
  ctx.fill(new Path2D(outline));
}

function drawMoth(ctx: CanvasRenderingContext2D, light: boolean) {
  const upperWing = new Path2D("M72 43C51 25 24 14 13 17C4 20 7 29 13 38L29 59Q40 68 54 59L72 49Z");
  const lowerWing = new Path2D("M72 47Q46 42 34 58Q23 76 33 81Q45 89 60 73L72 53Z");
  const base = light ? "#d8d8c6" : "#3a403a";
  const edge = light ? "#737966" : "#151c18";
  const speck = light ? "#4b5044" : "#a0a189";

  for (const mirror of [false, true]) {
    ctx.save();
    if (mirror) {
      ctx.translate(144, 0);
      ctx.scale(-1, 1);
    }
    for (const wing of [lowerWing, upperWing]) {
      const gradient = ctx.createLinearGradient(14, 22, 70, 69);
      gradient.addColorStop(0, base);
      gradient.addColorStop(.72, base);
      gradient.addColorStop(1, edge);
      ctx.fillStyle = gradient;
      ctx.fill(wing);
      ctx.lineWidth = .8;
      ctx.strokeStyle = edge;
      ctx.stroke(wing);
      ctx.save();
      ctx.clip(wing);
      ctx.fillStyle = speck;
      for (let spot = 0; spot < 115; spot++) {
        const x = 9 + (spot * 29.37) % 63;
        const y = 14 + (spot * 34.79) % 72;
        ctx.globalAlpha = light ? .22 + (spot % 5) * .08 : .10 + (spot % 5) * .04;
        ctx.fillRect(x, y, .6 + (spot % 4) * .5, .6 + (spot % 3) * .6);
      }
      ctx.globalAlpha = light ? .38 : .27;
      ctx.strokeStyle = speck;
      ctx.lineWidth = .65;
      ctx.stroke(new Path2D("M70 49Q50 42 27 34M70 48Q47 56 36 73M69 46Q40 43 16 23M67 48Q48 52 28 51"));
      ctx.restore();
    }
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.2;
    ctx.stroke(new Path2D("M71 38Q65 25 59 23"));
    ctx.restore();
  }

  paint(ctx, "M70 35Q72 32 74 35Q80 41 75 52Q76 66 72 74Q68 67 69 52Q64 42 70 35Z", edge);
  paint(ctx, "M69 41Q72 35 75 41Q75 53 72 57Q69 52 69 41", base);
}

const beaks = {
  "seed-finch": "M99 37Q111 33 129 52L102 59Q104 51 99 37Z",
  "insect-finch": "M100 43L139 50L101 54Q104 48 100 43Z",
  "plant-finch": "M97 37Q114 30 127 45Q131 51 123 57L102 60Q106 48 97 37Z",
};

function drawFinch(ctx: CanvasRenderingContext2D, kind: keyof typeof beaks) {
  ctx.lineCap = "round";
  ctx.strokeStyle = "#84664c";
  ctx.lineWidth = 4.5;
  ctx.stroke(new Path2D("M13 84Q65 81 121 88"));

  paint(ctx, "M48 59Q31 63 8 77L39 72L16 87L62 70Z", "#4c473b");
  ctx.strokeStyle = "#af947a";
  ctx.lineWidth = 1.9;
  ctx.stroke(new Path2D("M66 70L64 84L72 84M78 72L80 85L88 86"));
  const plumage = ctx.createLinearGradient(65, 30, 70, 85);
  plumage.addColorStop(0, "#675747");
  plumage.addColorStop(.52, "#927e61");
  plumage.addColorStop(1, "#dbc39b");
  paint(ctx, "M33 63Q50 45 66 41Q71 25 84 24Q104 20 108 40Q111 51 103 60Q97 76 74 79Q54 81 33 63Z", plumage);
  paint(ctx, "M38 63Q51 42 81 45Q91 54 82 63Q69 75 47 73Z", "#524a3f");
  ctx.strokeStyle = "#9f8d71";
  ctx.lineWidth = 1;
  ctx.stroke(new Path2D("M44 63Q58 60 77 50M47 68Q65 64 79 54M46 70Q57 70 68 64"));
  paint(ctx, beaks[kind], kind === "insect-finch" ? "#c7a35c" : "#d6ab62");
  paint(ctx, "M94 36A3.3 3.3 0 1 1 87.4 36A3.3 3.3 0 1 1 94 36", "#111612");
  paint(ctx, "M92 35A.9 .9 0 1 1 90.2 35A.9 .9 0 1 1 92 35", "#f6efda");
}

export function EvolutionSpecimen({ kind }: { kind: Specimen }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, 144, 96);
    if (kind === "light-moth" || kind === "dark-moth") drawMoth(context, kind === "light-moth");
    else drawFinch(context, kind);
  }, [kind]);

  return <canvas ref={canvas} width={288} height={192} aria-hidden />;
}
