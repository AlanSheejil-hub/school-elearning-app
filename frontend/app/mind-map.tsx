"use client";

import { ChevronRight, LoaderCircle, Network } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { api, locationLabel, type Source } from "./api-client";
import { CitationLinks } from "./citation-links";

export type MindMapBranch = { label: string; points: string[]; source_ids: number[] };

type MapNode = {
  id: string; label: string; parent?: string; sourceIds?: number[];
  branchIndex?: number; pointIndex?: number;
};
type Explanation = { answer: string; sources: Source[] };
type Selection = { node: MapNode; explanation?: Explanation; error?: string };
type MapContext = { publishedId: string } | { subject: string; bookId: string; grade: string };

export function MindMap({ title, branches, ...context }: { title: string; branches: MindMapBranch[] } & MapContext) {
  const id = useId();
  const [rootOpen, setRootOpen] = useState(false);
  const [openBranch, setOpenBranch] = useState<number | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const request = useRef<AbortController | null>(null);
  const explanations = useRef(new Map<string, Explanation>());

  useEffect(() => () => request.current?.abort(), []);

  function loadExplanation(node: MapNode, signal: AbortSignal) {
    const options = { method: "POST", headers: { "Content-Type": "application/json" }, signal };
    if ("publishedId" in context) {
      return api<Explanation>("mind-map-explanation", {
        ...options,
        body: JSON.stringify({ map_id: context.publishedId, branch_index: node.branchIndex, point_index: node.pointIndex }),
      });
    }

    const relatedTopics = [node.parent, node.id !== "root" ? title : null]
      .filter((label): label is string => Boolean(label))
      .map((label) => label.slice(0, 120));
    const question = [
      `Explain "${node.label.slice(0, 150)}" in the context of this mind map.`,
      relatedTopics.length ? `Related topics are ${relatedTopics.join(" and ")}.` : "",
    ].join(" ").trim();
    return api<Explanation>("tutor", {
      ...options,
      body: JSON.stringify({ subject: context.subject, book_id: context.bookId || null, grade: context.grade, question }),
    });
  }

  async function explain(node: MapNode) {
    request.current?.abort();
    const cached = explanations.current.get(node.id);
    setSelection({ node, explanation: cached });
    if (cached) return;

    const controller = new AbortController();
    request.current = controller;
    try {
      const explanation = await loadExplanation(node, controller.signal);
      if (controller.signal.aborted) return;
      if (explanation.sources.length) explanations.current.set(node.id, explanation);
      setSelection({ node, explanation });
    } catch (error) {
      if (!controller.signal.aborted) setSelection({ node, error: (error as Error).message });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  function nodeButton(node: MapNode, children?: { id: string; expanded: boolean }) {
    const selected = selection?.node.id === node.id;
    return <button type="button" className="mind-map-node" data-selected={selected}
      aria-pressed={children ? undefined : selected} aria-expanded={children?.expanded}
      aria-controls={children ? `${children.id} ${id}-explanation` : `${id}-explanation`}
      onClick={() => {
        if (node.id === "root") {
          setRootOpen((open) => !open);
          setOpenBranch(null);
        } else if (node.branchIndex !== undefined && node.pointIndex === undefined) {
          const index = node.branchIndex;
          setOpenBranch((open) => open === index ? null : index);
        }
        if (!selected) void explain(node);
      }}>
      {node.id === "root" && <Network size={19} aria-hidden />}
      <span>{node.label}</span>
      {children && <ChevronRight size={16} className="mind-map-chevron" aria-hidden />}
    </button>;
  }

  const loading = selection && !selection.explanation && !selection.error;

  return <section className="mind-map" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`} className="sr-only">{title} mind map</h2>
    <p className="mind-map-hint">Select a concept to open its branches and get a textbook explanation.</p>
    <div className="mind-map-scroll" role="region" aria-label="Mind map diagram" tabIndex={0}>
      <div className="mind-map-tree" data-expanded={rootOpen}>
        <div className="mind-map-root">{nodeButton({ id: "root", label: title }, { id: `${id}-branches`, expanded: rootOpen })}</div>
        <ul id={`${id}-branches`} className="mind-map-children mind-map-branches" role="list" hidden={!rootOpen}>
          {branches.map((branch, index) => {
            const pointsId = `${id}-points-${index}`;
            const expanded = openBranch === index;
            return <li key={branch.label} data-tone={index % 3}>
              {nodeButton(
                { id: `branch-${index}`, label: branch.label, sourceIds: branch.source_ids, branchIndex: index },
                { id: pointsId, expanded },
              )}
              <ul id={pointsId} className="mind-map-children mind-map-points" role="list" hidden={!expanded}>
                {branch.points.map((point, offset) => <li key={offset}>
                  {nodeButton({
                    id: `point-${index}-${offset}`, label: point, parent: branch.label, sourceIds: branch.source_ids,
                    branchIndex: index, pointIndex: offset,
                  })}
                </li>)}
              </ul>
            </li>;
          })}
        </ul>
      </div>
    </div>
    <section className="mind-map-explanation" id={`${id}-explanation`} aria-labelledby={`${id}-explanation-title`} hidden={!selection}>
      {selection && <>
        <h3 id={`${id}-explanation-title`}>{selection.node.label}</h3>
        <div role="status">
          {loading && <p className="mind-map-loading"><LoaderCircle size={17} className="spin" aria-hidden />Generating explanation…</p>}
          {selection.explanation && <p>{selection.explanation.answer}</p>}
        </div>
        {selection.error && <>
          <p role="alert">{selection.error}</p>
          <button type="button" className="button secondary" onClick={() => void explain(selection.node)}>Try again</button>
        </>}
        {!!selection.explanation?.sources.length && <div className="sources mind-map-sources">
          <h4>Explanation sources</h4>
          {selection.explanation.sources.map((source) => <details key={source.id}>
            <summary>{source.title} <span>{locationLabel(source)}</span></summary>
            <p>{source.text}</p>
          </details>)}
        </div>}
        {!!selection.node.sourceIds?.length && <CitationLinks ids={selection.node.sourceIds} />}
      </>}
    </section>
  </section>;
}
