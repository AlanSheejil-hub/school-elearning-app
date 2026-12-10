"use client";

import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import { ArrowRight, Workflow } from "lucide-react";
import { useMemo, useState } from "react";
import { CitationLinks } from "./citation-links";

export type ConceptChart = {
  nodes: { id: number; label: string }[];
  relationships: { from_id: number; to_id: number; label: string; source_ids: number[]; evidence: string }[];
};

const nodeWidth = 142;
const nodeHeight = 60;

function layOutConcepts(chart: ConceptChart) {
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>()
    .setGraph({ rankdir: "TB", ranksep: 37, nodesep: 21, edgesep: 22, marginx: 15, marginy: 15 })
    .setDefaultEdgeLabel(() => ({}));
  for (const node of chart.nodes) {
    graph.setNode(String(node.id), { width: nodeWidth, height: nodeHeight });
  }
  for (const link of chart.relationships) {
    graph.setEdge(String(link.from_id), String(link.to_id), {
      width: Math.min(138, Math.max(64, 16 + link.label.length * 6)), height: 42, labelpos: "r", labeloffset: 7,
    });
  }
  layout(graph);
  return {
    size: graph.graph(),
    nodes: chart.nodes.map((node) => ({ ...node, point: graph.node(String(node.id)) })),
    links: chart.relationships.map((link) => ({ ...link, edge: graph.edge(String(link.from_id), String(link.to_id)) })),
  };
}

export function ConceptMap({ title, chart }: { title: string; chart: ConceptChart }) {
  const diagram = useMemo(() => layOutConcepts(chart), [chart]);
  const concepts = new Map(chart.nodes.map((concept) => [concept.id, concept.label]));
  const [selected, setSelected] = useState<number | null>(null);
  return <section className="concept-map" aria-labelledby="concept-map-title">
    <header className="concept-map-heading">
      <span className="heading-icon"><Workflow size={21} aria-hidden /></span>
      <h2 id="concept-map-title">{title}</h2>
    </header>
    <p className="concept-map-hint">Select a concept to highlight its connections.</p>
    <div className="concept-map-scroll" role="region" aria-label="Concept diagram" tabIndex={0}>
      <div className="concept-map-diagram" style={{ width: diagram.size.width, height: diagram.size.height }}>
        {diagram.links.map(({ from_id, to_id, label, edge }) => {
          const active = selected === from_id || selected === to_id;
          const points = edge.points ?? [];
          return <div key={`${from_id}-${to_id}`} className="concept-link" aria-hidden="true" data-active={active}>
            {points.slice(1).map((point, index) => {
              const start = points[index];
              const x = point.x - start.x;
              const y = point.y - start.y;
              return <span key={index} className="concept-segment" data-arrow={index === points.length - 2}
                style={{ left: start.x, top: start.y, width: Math.hypot(x, y), transform: `rotate(${Math.atan2(y, x)}rad)` }} />;
            })}
            <span className="concept-edge-label" style={{ left: edge.x, top: edge.y, width: edge.width }}>{label}</span>
          </div>;
        })}
        {diagram.nodes.map(({ id, label, point }) => <button type="button" className="concept-node" key={id}
          style={{ left: point.x, top: point.y, width: nodeWidth, height: nodeHeight }}
          aria-pressed={selected === id} onClick={() => setSelected(selected === id ? null : id)}>{label}</button>)}
      </div>
    </div>
    <h3 className="concept-relationships-heading">Relationships and sources</h3>
    <ul className="concept-relationships" role="list">
      {chart.relationships.map(({ from_id, to_id, label, source_ids, evidence }) => <li key={`${from_id}-${to_id}`}
        data-active={selected === from_id || selected === to_id}>
        <p><strong>{concepts.get(from_id)}</strong> <span>{label}</span> <ArrowRight size={15} aria-hidden /> <strong>{concepts.get(to_id)}</strong></p>
        <blockquote>{evidence}</blockquote>
        <CitationLinks ids={source_ids} />
      </li>)}
    </ul>
  </section>;
}
