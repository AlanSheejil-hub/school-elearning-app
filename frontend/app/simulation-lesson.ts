import { api, type Source } from "./api-client";

export type SimulationVisual = {
  exhibit: "diagram" | "territory" | "structure" | "water" | "organism" | "particles" | "mechanism";
  interaction: "highlight" | "move" | "assemble" | "transform";
  label: string;
  parts: string[];
};

export type HistoryEvent = {
  action: "subordination" | "transfer" | "founding" | "expansion" | "contest" | "recognition";
  actors: string[];
  place: string | null;
  detail: string | null;
  quote: string;
  source_id: number;
};

export type EvolutionVisual = "moths_lichen" | "moths_soot" | "moth_population" | "finch_ancestor" | "finch_branches";

export type SimulationLesson = {
  scene: "sequence";
  classroom_id: string;
  book_id: string;
  topic: string;
  title: string;
  environment: "observatory" | "terrain" | "laboratory" | "ecosystem" | "workshop";
  steps: {
    label: string; narration: string; source_ids: number[]; visual: SimulationVisual;
    history_event?: HistoryEvent | null; evolution_visual?: EvolutionVisual | null;
  }[];
  sources: Source[];
};

export type SimulationNarration = { context: AudioContext; signal: AbortSignal; finish: () => void };

const simulationCommand = /\b(?:show|see|open|start|run|play|launch|demonstrate|visuali[sz]e|explain)\b/i;
const replyReference = /^(?:it|this|that|the same|the concept|the topic|the (?:last|previous) answer|what you just explained|and explain(?: (?:it|this|that))?)?$/i;

export function simulationIntent(question: string, previousTopic = ""): { topic: string } | null {
  const request = question.trim().replace(/^(?:(?:can|could|would|will) (?:you|we)\s+)?(?:please\s+)?/i, "")
    .replace(/[\s,]+please[?.!\s]*$/i, "");
  if (!/^simulate\b/i.test(request) && !(/\bsimulation\b/i.test(request) && simulationCommand.test(request))) return null;

  const topic = request
    .replace(/^(?:simulate|show|see|open|start|run|play|launch|demonstrate|visuali[sz]e|explain)\b\s*(?:me\s+)?/i, "")
    .replace(/\b(?:in|as|using|with)\s+(?:(?:the|a|an|this)\s+)?simulation(?:\s+world)?\b(?:\s+and explain(?:\s+(?:it|this|that))?)?[?,.! ]*$/i, "")
    .replace(/^(?:(?:the|a|an|this)\s+)?simulation(?:\s+world)?\b(?:\s+(?:of|about|for|on))?\s*/i, "")
    .replace(/[\s?,.!]+$/, "")
    .trim();
  return { topic: replyReference.test(topic) ? previousTopic : topic };
}

export async function loadSimulation(classroomId: string, bookId: string, topic: string, signal: AbortSignal, previousScene?: string) {
  const lesson = await api<SimulationLesson>("student-simulation", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ classroom_id: classroomId, book_id: bookId, topic, previous_scene: previousScene }),
  });
  const minimumSteps = lesson.steps[0]?.history_event ? 1 : 2;
  if (lesson.scene !== "sequence" || lesson.steps.length < minimumSteps || lesson.steps.length > 4) {
    throw new Error("The coach couldn’t open this simulation. Try another topic.");
  }
  return lesson;
}
