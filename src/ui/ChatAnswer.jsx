import { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkSermonCitations from "./sermonMarkdown.js";
import SermonCitation from "./SermonCitation";

export default function ChatAnswer({ answer, sources }) {
  const sourceMap = useMemo(() => new Map(sources.map((source) => [source.id, source])), [sources]);
  const components = useMemo(() => ({
    "sermon-citation": ({ node }) => {
      const source = sourceMap.get(node.properties["data-source-id"]);
      return source ? <SermonCitation source={source} /> : "[source unavailable]";
    },
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
    img: ({ alt }) => alt || null,
  }), [sourceMap]);

  return (
    <div className="chat-answer">
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm, [remarkSermonCitations, { sourceIds: [...sourceMap.keys()] }]]}
        components={components}
      >
        {answer}
      </Markdown>
    </div>
  );
}
