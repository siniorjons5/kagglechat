const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  zwnj: "\u200c",
  zwj: "\u200d",
  rlm: "\u200f",
  lrm: "\u200e",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
  middot: "·",
  bull: "•",
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z0-9]+);/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_ENTITIES) {
      return NAMED_ENTITIES[lower];
    }
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
    } else if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
    }
    return full;
  });
}

function stripBoilerplate(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<canvas\b[^>]*>[\s\S]*?<\/canvas>/gi, " ")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, " ")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " ")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, " ")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, " ")
    .replace(/<dialog\b[^>]*>[\s\S]*?<\/dialog>/gi, " ")
    .replace(/<button\b[^>]*>[\s\S]*?<\/button>/gi, " ")
    .replace(/<select\b[^>]*>[\s\S]*?<\/select>/gi, " ");
}

function htmlChunkToText(chunk: string): string {
  const withBreaks = chunk
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote|pre|dt|dd)>/gi, "\n")
    .replace(/<(li|dt|dd)\b[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeHtmlEntities(withBreaks);
  const rawLines = decoded
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .filter((line) => line.length > 0 && line !== "•");

  // Deduplicate adjacent identical lines
  const deduped: string[] = [];
  for (const line of rawLines) {
    if (deduped.length > 0 && deduped[deduped.length - 1] === line) {
      continue;
    }
    deduped.push(line);
  }

  // Drop dense runs of 5+ short bullet items (language switchers, menus, tag clouds)
  const filtered: string[] = [];
  let i = 0;
  while (i < deduped.length) {
    if (deduped[i].startsWith("• ") && deduped[i].length < 40) {
      let j = i;
      while (
        j < deduped.length &&
        deduped[j].startsWith("• ") &&
        deduped[j].length < 40
      ) {
        j += 1;
      }
      if (j - i >= 5) {
        i = j;
        continue;
      }
    }
    filtered.push(deduped[i]);
    i += 1;
  }

  return filtered.join("\n").trim();
}

export interface ExtractedPageContent {
  title: string;
  text: string;
}

/**
 * Extracts clean, readable main text from raw HTML or plain text without
 * executing scripts or using DOM sinks. Works identically in Node and Electron.
 */
export function extractReadableText(
  rawBody: string,
  contentType = "text/html",
  maxChars = 3500
): ExtractedPageContent {
  if (!rawBody || !rawBody.trim()) {
    return { title: "", text: "" };
  }

  const lowerType = contentType.toLowerCase();
  if (lowerType.includes("text/plain") || lowerType.includes("text/markdown")) {
    return {
      title: "",
      text: rawBody.replace(/\r/g, "").trim().slice(0, maxChars),
    };
  }

  const titleMatch = rawBody.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200)
    : "";

  const metaDescMatch =
    rawBody.match(
      /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i
    ) ||
    rawBody.match(
      /<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i
    ) ||
    rawBody.match(
      /<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["'][^>]*>/i
    );
  const metaDesc = metaDescMatch
    ? decodeHtmlEntities(metaDescMatch[1]).replace(/\s+/g, " ").trim()
    : "";

  const cleanedHtml = stripBoilerplate(rawBody);

  // Prefer <article> or <main> content when it contains meaningful body text
  let primaryChunk = cleanedHtml;
  const articleMatch = cleanedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = cleanedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);

  const articleText = articleMatch ? htmlChunkToText(articleMatch[1]) : "";
  const mainText = mainMatch ? htmlChunkToText(mainMatch[1]) : "";

  if (articleText.length >= 250) {
    primaryChunk = articleMatch![1];
  } else if (mainText.length >= 250) {
    primaryChunk = mainMatch![1];
  } else {
    const bodyMatch = cleanedHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyMatch) {
      primaryChunk = bodyMatch[1];
    }
  }

  let extracted = htmlChunkToText(primaryChunk);
  if (extracted.length < 180 && primaryChunk !== cleanedHtml) {
    // Fallback to whole cleaned HTML if <article>/<main> was mostly boilerplate
    const fullText = htmlChunkToText(cleanedHtml);
    if (fullText.length > extracted.length) {
      extracted = fullText;
    }
  }

  if (metaDesc && !extracted.includes(metaDesc.slice(0, 40))) {
    extracted = extracted ? `${metaDesc}\n\n${extracted}` : metaDesc;
  }

  if (extracted.length > maxChars) {
    extracted = `${extracted.slice(0, maxChars).trimEnd()}…`;
  }

  return { title, text: extracted };
}
