import { ArrowRight, Leaf, ScanEye, Sprout } from "lucide-react";
import { EvolutionSpecimen } from "./evolution-specimen";
import type { EvolutionVisual } from "./simulation-lesson";
import styles from "./evolution-exhibit.module.css";

const moths = [
  { kind: "light-moth", label: "Light moth" },
  { kind: "dark-moth", label: "Dark moth" },
] as const;

const finches = [
  { kind: "insect-finch", food: "Insects", characteristic: "Slender beak" },
  { kind: "plant-finch", food: "Plant foods", characteristic: "Broader beak" },
] as const;

export function EvolutionExhibit({ visual, demonstrated }: { visual: EvolutionVisual; demonstrated: boolean }) {
  if (visual === "moths_lichen" || visual === "moths_soot") {
    const exposed = visual === "moths_lichen" ? "dark-moth" : "light-moth";
    return <span className={`${styles.board} ${styles.bark}`} data-evolution-visual={visual} data-demonstrated={demonstrated} aria-hidden>
      <span className={styles.boardTitle}><Leaf size={15} /> {visual === "moths_lichen" ? "Pale, lichen-covered bark" : "Dark, soot-covered bark"}</span>
      <span className={styles.mothPair}>
        {moths.map(({ kind, label }) => <span className={styles.moth} key={kind} data-exposed={kind === exposed}>
          <span className={styles.mothDrawing}><EvolutionSpecimen kind={kind} /></span>
          <strong>{label}</strong>
          <span className={styles.contrast}>
            {kind === exposed ? <><ScanEye size={13} /> Easier to spot</> : "Blends with bark"}
          </span>
        </span>)}
      </span>
    </span>;
  }

  if (visual === "moth_population") {
    return <span className={`${styles.board} ${styles.population}`} data-evolution-visual={visual} data-demonstrated={demonstrated} aria-hidden>
      <span className={styles.populationCard}>
        <strong>Before industrialisation</strong>
        <EvolutionSpecimen kind="light-moth" />
        <span>Light moths more common</span>
      </span>
      <ArrowRight size={20} className={styles.populationArrow} />
      <span className={styles.populationCard}>
        <strong>After industrialisation</strong>
        <EvolutionSpecimen kind="dark-moth" />
        <span>Dark moths more common</span>
      </span>
    </span>;
  }

  const branching = visual === "finch_branches";
  return <span className={`${styles.board} ${styles.island}`} data-evolution-visual={visual} data-demonstrated={demonstrated} aria-hidden>
    <span className={styles.ancestor}>
      <EvolutionSpecimen kind="seed-finch" />
      <span className={styles.finchText}><strong>Seed-eating ancestor</strong>{!branching && <span><Sprout size={14} /> Thick beak for seeds</span>}</span>
    </span>
    {branching && <>
      <span className={styles.branches} />
      <span className={styles.finchPair}>
        {finches.map(({ kind, food, characteristic }) => <span key={kind} className={styles.descendant}>
          <EvolutionSpecimen kind={kind} />
          <strong>{food}</strong><span>{characteristic}</span>
        </span>)}
      </span>
    </>}
  </span>;
}
