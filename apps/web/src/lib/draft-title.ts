const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MARK = /\s*[·•-]\s*(?:revised|v(\d+))\s*$/i;

/**
 * A saved draft's title as the Administrator should read it: no record identifiers, no stacked
 * `· revised · revised` marks, one trailing `· vN`. Anything else the Administrator typed stays.
 */
export function displayDraftTitle(title: string | null | undefined, fallback = 'Saved draft') {
  let text = (title ?? '').replace(UUID, ' ').replace(/\s+/g, ' ').trim();
  let revision = 1;
  let marked = false;
  for (let match = MARK.exec(text); match; match = MARK.exec(text)) {
    marked = true;
    revision = match[1] ? Math.max(revision, Number(match[1])) : revision + 1;
    text = text.slice(0, match.index).trimEnd();
  }
  // A title that was only an identifier leaves a dangling separator.
  text = text.replace(/^[\s—–·•-]+/, '').replace(/[\s—–·•-]+$/, '');
  if (!text) text = fallback;
  return marked ? `${text} · v${revision}` : text;
}
