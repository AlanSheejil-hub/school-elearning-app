import { locationLabel, type Source } from "./api-client";

export function CitationLinks({ ids }: { ids: number[] }) {
  return <div className="citation-list">
    {[...new Set(ids)].map((id) => <a href={`#source-${id}`} key={id} onClick={() => {
      const source = document.getElementById(`source-${id}`);
      if (source instanceof HTMLDetailsElement) source.open = true;
    }}>Source {id}</a>)}
  </div>;
}
export function TextbookSources({ sources }: { sources: Source[] }) {
  return <div className="sources">
    <h3>Textbook sources</h3>
    {sources.map((source) => <details id={`source-${source.id}`} key={source.id}>
      <summary>{source.id}. {source.title} <span>{locationLabel(source)}</span></summary>
      <p>{source.text}</p>
    </details>)}
  </div>;
}
