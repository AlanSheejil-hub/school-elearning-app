"use client";

import { useState, type Ref } from "react";
import { Box, Compass, Droplets, Flower2, Layers3, Settings, Sparkles } from "lucide-react";
import type { EvolutionVisual, HistoryEvent, SimulationVisual } from "./simulation-lesson";
import { EvolutionExhibit } from "./evolution-exhibit";
import { HistoryExhibit } from "./history-exhibit";
import coachAvatar from "./study-coach.webp";
import styles from "./simulation-world.module.css";

const exhibitIcons = {
  diagram: Layers3, territory: Compass, structure: Box, water: Droplets,
  organism: Flower2, particles: Sparkles, mechanism: Settings,
};

export function SimulationScene({ visual, historyEvent, evolutionVisual, stepLabel, stepIndex, speaking, narrationRun, demonstrated, voiceMeter }: {
  visual: SimulationVisual; historyEvent?: HistoryEvent | null; evolutionVisual?: EvolutionVisual | null; stepLabel: string; stepIndex: number;
  speaking: boolean; narrationRun: number; demonstrated: boolean; voiceMeter: Ref<HTMLSpanElement>;
}) {
  const [preview, setPreview] = useState({ stage: -1, count: 0 });
  const Icon = exhibitIcons[visual.exhibit];
  const movement = `${stepIndex}-${preview.count}-${narrationRun}`;
  const hasDiagram = Boolean(historyEvent || evolutionVisual);
  const showDemonstration = demonstrated || preview.stage === stepIndex;
  const engaged = !hasDiagram || showDemonstration;
  const exhibitLabel = hasDiagram ? stepLabel : visual.label;

  return <div className={styles.scene} data-station={stepIndex % 2}>
    <div className={styles.floor} aria-hidden />
    <div className={styles.stage}>
      <div className={styles.robotPosition} aria-hidden>
        <div className={engaged ? styles.robotMovement : undefined} key={movement}>
          <span ref={voiceMeter} className={styles.robot} data-speaking={speaking}>
            <img src={coachAvatar.src} width={256} height={256} alt="" draggable={false} />
            <span className="student-coach-mouth" />
            {engaged && <span className={styles.contact} />}
          </span>
        </div>
        <span className={styles.hoverBase} />
      </div>
      <div className={styles.exhibitPosition}>
        <button type="button" className={styles.exhibit} onClick={() => setPreview(({ count }) => ({ stage: stepIndex, count: count + 1 }))}
          aria-label={`Demonstrate ${exhibitLabel}`}>
          {hasDiagram ? <span className={`${styles.projection} ${styles.diagramProjection}`} key={movement}>
            {evolutionVisual && <EvolutionExhibit visual={evolutionVisual} demonstrated={showDemonstration} />}
            {historyEvent && <HistoryExhibit event={historyEvent} demonstrated={showDemonstration} />}
          </span> : <span className={styles.projection} data-exhibit={visual.exhibit} key={movement}>
            <span className={styles.projectionInner} data-interaction={visual.interaction}>
              <span className={styles.exhibitObject} aria-hidden><Icon strokeWidth={1.3} /></span>
              {visual.parts.map((part, index) => <span key={`${part}-${index}`} className={styles.exhibitPart}>{part}</span>)}
            </span>
          </span>}
          <span className={styles.pedestal} aria-hidden />
          <span className={styles.exhibitSwitch} key={`switch-${movement}`} data-engaged={engaged} aria-hidden />
          <span className={styles.exhibitName}>{exhibitLabel}</span>
        </button>
      </div>
    </div>
  </div>;
}
