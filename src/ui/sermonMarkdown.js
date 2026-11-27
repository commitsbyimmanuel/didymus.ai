// Convert citations in Markdown text into React components, never injected HTML.
// Code, links and images retain their literal content.
export default function remarkSermonCitations({ sourceIds }) {
  const valid = new Set(sourceIds);
  function walk(node) {
    if (!node.children || ["link", "linkReference", "image", "imageReference"].includes(node.type)) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text") {
        walk(child);
        return [child];
      }
      return child.value.split(/(\[S\d+\])/g).filter(Boolean).map((text) => {
        if (!/^\[S\d+\]$/.test(text)) return { type: "text", value: text };
        const id = text.slice(1, -1);
        if (!valid.has(id)) return { type: "text", value: "[source unavailable]" };
        return {
          type: "sermonCitation",
          data: { hName: "sermon-citation", hProperties: { "data-source-id": id } },
        };
      });
    });
  }
  return walk;
}
