import { esc } from "./core.js";

  function safeMarkdownUrl(value) {
    const url = String(value || "")
      .trim()
      .replace(/^<|>$/g, "");
    if (/^(https?:\/\/|mailto:)/i.test(url)) return url;
    return "";
  }

  function markdownInline(raw) {
    const tokens = [];
    const put = (html) => {
      const key = `\u0000${tokens.length}\u0000`;
      tokens.push(html);
      return key;
    };
    let text = String(raw ?? "").replace(/\u0000/g, "");
    text = text.replace(/`([^`\n]+)`/g, (_, code) => put(`<code>${esc(code)}</code>`));
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      const safe = safeMarkdownUrl(url);
      if (!safe) return match;
      return put(
        `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${markdownInline(label)}</a>`
      );
    });
    text = esc(text);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    text = text.replace(/(^|[^_\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1<em>$2</em>");
    let guard = 0;
    while (text.includes("\u0000") && guard < 10) {
      let changed = false;
      text = text.replace(/\u0000(\d+)\u0000/g, (_, index) => {
        changed = true;
        return tokens[Number(index)] ?? "";
      });
      if (!changed) break;
      guard += 1;
    }
    return text;
  }

  function splitMarkdownTableRow(line) {
    let trimmed = String(line || "").trim();
    if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
    if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
    return trimmed.split("|").map((cell) => cell.trim());
  }

  function markdownToHtml(raw) {
    const source = String(raw ?? "").replace(/\r\n?/g, "\n").trim();
    if (!source) return "";
    const lines = source.split("\n");
    const html = [];
    const tableSeparator =
      /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;
    const isBlockStart = (line) =>
      /^\s*```/.test(line) ||
      /^\s*#{1,6}\s+/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*[-*+]\s+/.test(line) ||
      /^\s*\d+[.)]\s+/.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }

      if (/^\s*```/.test(line)) {
        const code = [];
        i += 1;
        while (i < lines.length && !/^\s*```/.test(lines[i])) {
          code.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        html.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
        continue;
      }

      const heading = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        const level = heading[1].length;
        html.push(`<h${level}>${markdownInline(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        html.push("<hr />");
        i += 1;
        continue;
      }

      if (i + 1 < lines.length && line.includes("|") && tableSeparator.test(lines[i + 1])) {
        const header = splitMarkdownTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          rows.push(splitMarkdownTableRow(lines[i]));
          i += 1;
        }
        const headHtml = header.map((cell) => `<th>${markdownInline(cell)}</th>`).join("");
        const bodyHtml = rows
          .map(
            (row) =>
              `<tr>${header
                .map((_, index) => `<td>${markdownInline(row[index] || "")}</td>`)
                .join("")}</tr>`
          )
          .join("");
        html.push(
          `<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`
        );
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        const quote = [];
        while (i < lines.length) {
          const match = /^\s*>\s?(.*)$/.exec(lines[i]);
          if (!match) break;
          quote.push(match[1]);
          i += 1;
        }
        html.push(`<blockquote>${markdownToHtml(quote.join("\n"))}</blockquote>`);
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length) {
          const match = /^\s*[-*+]\s+(.+)$/.exec(lines[i]);
          if (!match) break;
          items.push(`<li>${markdownInline(match[1])}</li>`);
          i += 1;
        }
        html.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length) {
          const match = /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]);
          if (!match) break;
          items.push(`<li>${markdownInline(match[1])}</li>`);
          i += 1;
        }
        html.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      const paragraph = [];
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim() || isBlockStart(current)) break;
        if (
          i + 1 < lines.length &&
          current.includes("|") &&
          tableSeparator.test(lines[i + 1])
        ) {
          break;
        }
        paragraph.push(current);
        i += 1;
      }
      if (paragraph.length) {
        html.push(`<p>${paragraph.map(markdownInline).join("<br />")}</p>`);
      } else {
        html.push(`<p>${markdownInline(line)}</p>`);
        i += 1;
      }
    }

    return html.join("");
  }

export {
  markdownInline,
  markdownToHtml,
};
