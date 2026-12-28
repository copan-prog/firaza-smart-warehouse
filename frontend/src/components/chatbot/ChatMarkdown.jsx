import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

const ALLOWED_LINK_PROTOCOLS = new Set(['https:', 'http:']);
const ALLOWED_MARKDOWN_ELEMENTS = [
  'p',
  'br',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'blockquote',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'a',
];
const REMARK_PLUGINS = [remarkGfm, remarkBreaks];

function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

// Restrict rendered links strictly to http(s) to prevent javascript:, data:, or protocol-relative XSS
function sanitizeMarkdownUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return '';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || hasControlCharacters(trimmed)) {
    return '';
  }

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_LINK_PROTOCOLS.has(parsed.protocol)) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function buildMarkdownComponents(compact) {
  const paragraphSpacing = compact ? 'mb-2 last:mb-0' : 'mb-2.5 last:mb-0';
  const headingClass = compact
    ? 'mt-3 mb-1.5 font-semibold text-[#182A2A] first:mt-0'
    : 'mt-3.5 mb-1.5 font-semibold text-[#182A2A] first:mt-0';
  const listSpacing = compact ? 'my-1.5 space-y-1 pl-4' : 'my-2 space-y-1 pl-5';
  const cellPadding = compact ? 'px-2.5 py-1.5' : 'px-3 py-2';
  const tableText = compact
    ? 'text-[11.5px] leading-[16px]'
    : 'text-[13px] leading-[18px]';
  const preText = compact
    ? 'p-2.5 text-[11px] leading-[16px]'
    : 'p-3 text-[12.5px] leading-[18px]';

  return {
    p: ({ children }) => <p className={`${paragraphSpacing} break-words`}>{children}</p>,
    h1: ({ children }) => (
      <h1 className={`${headingClass} ${compact ? 'text-[14px]' : 'text-[16px]'}`}>
        {children}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 className={`${headingClass} ${compact ? 'text-[13.5px]' : 'text-[15px]'}`}>
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 className={`${headingClass} ${compact ? 'text-[13px]' : 'text-[14.5px]'}`}>
        {children}
      </h3>
    ),
    h4: ({ children }) => (
      <h4 className={`${headingClass} ${compact ? 'text-[12.5px]' : 'text-[14px]'}`}>
        {children}
      </h4>
    ),
    strong: ({ children }) => (
      <strong className="font-semibold text-[#11241d]">{children}</strong>
    ),
    em: ({ children }) => <em className="italic">{children}</em>,
    del: ({ children }) => <del className="text-[#5f7269] line-through">{children}</del>,
    ul: ({ children }) => (
      <ul className={`${listSpacing} list-disc marker:text-[#157A62]`}>{children}</ul>
    ),
    ol: ({ children }) => (
      <ol className={`${listSpacing} list-decimal marker:font-medium marker:text-[#157A62]`}>
        {children}
      </ol>
    ),
    li: ({ children }) => <li className="break-words pl-0.5">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className="my-2 border-l-2 border-[#157A62]/60 bg-[#f4f7f5] py-1.5 pl-3 pr-2 text-[#3a4f46] italic">
        {children}
      </blockquote>
    ),
    hr: () => <hr className="my-3 border-[#dce6e1]" />,
    pre: ({ children }) => (
      <pre
        className={`scrollbar-thin my-2 max-w-full overflow-x-auto rounded-lg border border-[#dce6e1] bg-[#f4f7f5] font-mono text-[#182A2A] [&>code]:rounded-none [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit ${preText}`}
      >
        {children}
      </pre>
    ),
    code: ({ children }) => (
      <code className="rounded bg-[#edf2ef] px-1.5 py-0.5 font-mono text-[0.92em] text-[#115e4b]">
        {children}
      </code>
    ),
    table: ({ children }) => (
      <div className="scrollbar-thin my-2 max-w-full overflow-x-auto rounded-lg border border-[#dce6e1] bg-white">
        <table className={`w-full border-collapse text-left ${tableText}`}>
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="bg-[#f2f6f4] text-[#182A2A]">{children}</thead>
    ),
    tbody: ({ children }) => <tbody className="divide-y divide-[#e8eeeb]">{children}</tbody>,
    tr: ({ children }) => <tr className="transition-colors hover:bg-[#f9fbfa]">{children}</tr>,
    th: ({ children }) => (
      <th
        className={`whitespace-nowrap border-b border-[#dce6e1] font-semibold text-[#182A2A] ${cellPadding}`}
      >
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className={`align-top text-[#162b23] ${cellPadding}`}>{children}</td>
    ),
    a: ({ href, children }) => {
      const safeHref = sanitizeMarkdownUrl(href);
      if (!safeHref) {
        return <span>{children}</span>;
      }
      return (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="font-medium text-[#157A62] underline decoration-[#157A62]/40 underline-offset-2 transition-colors hover:text-[#116450]"
        >
          {children}
        </a>
      );
    },
  };
}

export default function ChatMarkdown({ content, compact = false, className = '' }) {
  const components = useMemo(() => buildMarkdownComponents(compact), [compact]);

  if (typeof content !== 'string' || !content) {
    return null;
  }

  return (
    <div className={`w-full min-w-0 max-w-full break-words text-[#162b23] ${className}`}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        allowedElements={ALLOWED_MARKDOWN_ELEMENTS}
        unwrapDisallowed
        skipHtml
        urlTransform={sanitizeMarkdownUrl}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
