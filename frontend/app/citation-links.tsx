import { locationLabel, type Source } from "./api-client";

export function CitationLinks({ ids, prefix = "source" }: { ids: number[]; prefix?: string }) {
  return <div className="citation-list">
    {[...new Set(ids)].map((id) => <a href={`#${prefix}-${id}`} key={id} onClick={() => {
      const source = document.getElementById(`${prefix}-${id}`);
      if (source instanceof HTMLDetailsElement) source.open = true;
    }}>Source {id}</a>)}
  </div>;
}
export function TextbookSources({ sources, prefix = "source" }: { sources: Source[]; prefix?: string }) {
  return <div className="sources">
    <h3>Textbook sources</h3>
    {sources.map((source) => <details id={`${prefix}-${source.id}`} key={source.id}>
      <summary>{source.id}. {source.title} <span>{locationLabel(source)}</span></summary>
      <p>{source.text}</p>
    </details>)}
  </div>;
}
