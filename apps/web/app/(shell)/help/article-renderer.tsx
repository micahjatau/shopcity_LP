'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Info, TriangleAlert } from 'lucide-react';
import type {
  Guide,
  GuideBlock,
  GuideCallout,
  GuideParagraph,
  GuideTable,
} from './guides';

const BEFORE_ID = 'sc-help-before-you-begin';
const RELATED_ID = 'sc-help-related-guides';

type GuideArticleRendererProps = Readonly<{
  guide: Guide;
  visibleGuides?: Guide[];
  relatedGuides?: Guide[];
}>;

type RichParagraphProps = Readonly<{
  children: GuideParagraph;
  className?: string;
}>;

type TocItem = Readonly<{ id: string; label: string }>;

function InlineParts({ parts }: Readonly<{ parts: GuideParagraph }>) {
  return (
    <>
      {parts.map((part, index) =>
        typeof part === 'string' ? (
          part
        ) : (
          <strong key={`${index}-${part.strong}`}>{part.strong}</strong>
        ),
      )}
    </>
  );
}

function RichParagraph({ children, className }: RichParagraphProps) {
  return (
    <p className={className}>
      <InlineParts parts={children} />
    </p>
  );
}

function GuideTableView({ table }: Readonly<{ table: GuideTable }>) {
  const accessibleName =
    table.caption ??
    `${table.headers[0]} and ${table.headers.slice(1).join(', ')}`;

  return (
    <div
      className="sc-help-table-scroll"
      role="region"
      aria-label={accessibleName}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- support keyboard scrolling if a future table overflows on mobile.
      tabIndex={0}
    >
      <table className="sc-help-table">
        {table.caption ? <caption>{table.caption}</caption> : null}
        <thead>
          <tr>
            {table.headers.map((header) => (
              <th scope="col" key={header}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={`row-${rowIndex}`}>
              {row.map((cell, cellIndex) =>
                cellIndex === 0 ? (
                  <th scope="row" key={`cell-${cellIndex}`}>
                    <InlineParts parts={cell} />
                  </th>
                ) : (
                  <td key={`cell-${cellIndex}`}>
                    <InlineParts parts={cell} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GuideCalloutView({
  callout,
  id,
}: Readonly<{ callout: GuideCallout; id: string }>) {
  const titleId = `${id}-title`;
  const Icon = callout.tone === 'warning' ? TriangleAlert : Info;

  return (
    <aside
      className={`sc-help-callout sc-help-callout--${callout.tone}`}
      role="note"
      aria-labelledby={titleId}
    >
      <Icon
        className="sc-help-callout__icon"
        size={16}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <div>
        <h3 id={titleId}>{callout.title}</h3>
        {callout.paragraphs.map((paragraph, paragraphIndex) => (
          <RichParagraph
            key={`${id}-paragraph-${paragraphIndex}`}
            className="sc-help-callout__paragraph"
          >
            {paragraph}
          </RichParagraph>
        ))}
      </div>
    </aside>
  );
}

function GuideBlockView({
  block,
  calloutId,
}: Readonly<{ block: GuideBlock; calloutId: string }>) {
  switch (block.type) {
    case 'paragraph':
      return <RichParagraph>{block.content}</RichParagraph>;
    case 'list':
      return (
        <ul className="sc-help-article__list">
          {block.items.map((item, index) => (
            <li key={`${calloutId}-item-${index}`}>
              <InlineParts parts={item} />
            </li>
          ))}
        </ul>
      );
    case 'table':
      return <GuideTableView table={block.table} />;
    case 'callout':
      return <GuideCalloutView callout={block.callout} id={calloutId} />;
  }
}

function OnThisPageLinks({
  items,
  activeId,
}: Readonly<{ items: TocItem[]; activeId: string }>) {
  return (
    <nav aria-label="On this page">
      <ul className="sc-help-toc__list">
        {items.map((item) => (
          <li key={item.id}>
            <a
              className="sc-help-toc__link"
              href={`#${item.id}`}
              aria-current={activeId === item.id ? 'location' : undefined}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function DesktopTableOfContents({
  items,
  activeId,
}: Readonly<{ items: TocItem[]; activeId: string }>) {
  return (
    <aside className="sc-help-toc sc-help-toc--desktop">
      <p className="sc-help-toc__title">On this page</p>
      <OnThisPageLinks items={items} activeId={activeId} />
    </aside>
  );
}

function MobileTableOfContents({
  items,
  activeId,
}: Readonly<{ items: TocItem[]; activeId: string }>) {
  return (
    <details className="sc-help-toc sc-help-toc--mobile">
      <summary>On this page</summary>
      <OnThisPageLinks items={items} activeId={activeId} />
    </details>
  );
}

function ArticlePager({
  previous,
  next,
}: Readonly<{ previous?: Guide; next?: Guide }>) {
  if (!previous && !next) return null;

  return (
    <nav
      className="sc-help-article-pager"
      aria-label="Previous and next articles"
    >
      {previous ? (
        <Link
          className="sc-help-article-pager__link sc-help-article-pager__link--previous"
          href={`/help/${previous.category}/${previous.slug}`}
        >
          <span>Previous article</span>
          <strong>{previous.title}</strong>
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
      {next ? (
        <Link
          className="sc-help-article-pager__link sc-help-article-pager__link--next"
          href={`/help/${next.category}/${next.slug}`}
        >
          <span>Next article</span>
          <strong>{next.title}</strong>
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  );
}

export default function GuideArticleRenderer({
  guide,
  visibleGuides = [],
  relatedGuides = [],
}: GuideArticleRendererProps) {
  const content = guide.content;
  const authorizedRelatedGuides = relatedGuides.filter(
    (candidate) =>
      candidate.category === guide.category && candidate.slug !== guide.slug,
  );
  const tocItems = useMemo<TocItem[]>(
    () =>
      content
        ? [
            ...(content.beforeYouBegin?.length
              ? [{ id: BEFORE_ID, label: 'Before you begin' }]
              : []),
            ...content.steps.map((step, index) => ({
              id: `sc-help-step-${index + 1}`,
              label: step.title,
            })),
            ...(content.sections ?? []).map((section) => ({
              id: section.id,
              label: section.title,
            })),
            ...(authorizedRelatedGuides.length
              ? [{ id: RELATED_ID, label: 'Related guides' }]
              : []),
          ]
        : [],
    [authorizedRelatedGuides.length, content],
  );
  const [activeId, setActiveId] = useState(tocItems[0]?.id ?? '');

  useEffect(() => {
    if (!tocItems.length || typeof IntersectionObserver === 'undefined') return;

    const sections = tocItems
      .map((item) => document.getElementById(item.id))
      .filter((element): element is HTMLElement => element !== null);
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (left, right) =>
              left.boundingClientRect.top - right.boundingClientRect.top,
          );
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-18% 0px -66% 0px', threshold: 0 },
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [tocItems]);

  if (!content) {
    return (
      <article className="sc-help-article">
        <h1>{guide.title}</h1>
        <ol className="sc-help-legacy-steps">
          {guide.steps.map((step, index) => (
            <li key={`legacy-step-${index}`}>{step}</li>
          ))}
        </ol>
      </article>
    );
  }

  const categoryGuides = visibleGuides.filter(
    (candidate) => candidate.category === guide.category,
  );
  const currentIndex = categoryGuides.findIndex(
    (candidate) => candidate.slug === guide.slug,
  );
  const previous =
    currentIndex > 0 ? categoryGuides[currentIndex - 1] : undefined;
  const next =
    currentIndex >= 0 && currentIndex < categoryGuides.length - 1
      ? categoryGuides[currentIndex + 1]
      : undefined;

  return (
    <div className="sc-help-article-layout">
      <article className="sc-help-article">
        <h1>{guide.title}</h1>
        <RichParagraph className="sc-help-article__intro">
          {content.introduction}
        </RichParagraph>
        <MobileTableOfContents items={tocItems} activeId={activeId} />

        {content.beforeYouBegin?.length ? (
          <section
            className="sc-help-article__section"
            aria-labelledby={`${BEFORE_ID}-title`}
            id={BEFORE_ID}
          >
            <h2 id={`${BEFORE_ID}-title`}>Before you begin</h2>
            <ul className="sc-help-article__list">
              {content.beforeYouBegin.map((item, index) => (
                <li key={`prerequisite-${index}`}>
                  <InlineParts parts={item} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="sc-help-steps">
          {content.steps.map((step, index) => {
            const headingId = `sc-help-step-${index + 1}`;
            return (
              <section
                className="sc-help-step"
                aria-labelledby={headingId}
                key={headingId}
              >
                <h2
                  id={headingId}
                  className="sc-help-step__heading"
                  aria-label={`Step ${index + 1}: ${step.title}`}
                >
                  <span className="sc-help-step__index" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="sc-help-step__title">{step.title}</span>
                </h2>
                {step.blocks.map((block, blockIndex) => (
                  <GuideBlockView
                    key={`${headingId}-block-${blockIndex}`}
                    block={block}
                    calloutId={`${headingId}-callout-${blockIndex}`}
                  />
                ))}
              </section>
            );
          })}
        </div>

        {(content.sections ?? []).map((section) => (
          <section
            className="sc-help-article__section"
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            key={section.id}
          >
            <h2 id={`${section.id}-title`}>{section.title}</h2>
            {section.blocks.map((block, blockIndex) => (
              <GuideBlockView
                key={`${section.id}-block-${blockIndex}`}
                block={block}
                calloutId={`${section.id}-callout-${blockIndex}`}
              />
            ))}
          </section>
        ))}

        <ArticlePager previous={previous} next={next} />

        {authorizedRelatedGuides.length ? (
          <section
            id={RELATED_ID}
            className="sc-help-article__section sc-help-related"
            aria-labelledby="sc-help-related-title"
          >
            <h2 id="sc-help-related-title">Related guides</h2>
            <div className="sc-help-related-grid">
              {authorizedRelatedGuides.map((related) => (
                <Link
                  className="sc-help-related-link"
                  href={`/help/${related.category}/${related.slug}`}
                  key={`${related.category}/${related.slug}`}
                >
                  <span>{related.title}</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </article>
      {tocItems.length ? (
        <DesktopTableOfContents items={tocItems} activeId={activeId} />
      ) : null}
    </div>
  );
}
