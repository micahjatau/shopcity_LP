'use client';
import { useState } from 'react';
import Link from 'next/link';
import {
  ShoppingCart,
  ShieldCheck,
  Settings,
  Search,
  FileText,
  ChevronRight,
  Headset,
} from 'lucide-react';
import { categories, searchGuides, type Guide, type Category } from './guides';
import GuideArticleRenderer from './article-renderer';
import './help.css';
const labels = {
  cashier: 'Cashier',
  supervisor: 'Supervisor',
  admin: 'Administrator',
};
const icons = {
  cashier: ShoppingCart,
  supervisor: ShieldCheck,
  admin: Settings,
};
const summaries = {
  cashier: 'Purchases and credit',
  supervisor: 'Cards and approvals',
  admin: 'Users and devices',
};
export default function Help({
  items,
  article,
}: {
  items: Guide[];
  article?: Guide;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Category>();
  const results = article
    ? items.filter(
        (guide) =>
          guide.category === article.category && guide.slug !== article.slug,
      )
    : searchGuides(items, query, filter);
  const showRoleSubtitle =
    new Set(results.map((guide) => guide.category)).size > 1;
  return (
    <section
      className={`sc-help${article?.content ? ' sc-help--structured-article' : ''}`}
    >
      {article ? (
        <>
          <Link href="/help">← All guides</Link>
          <GuideArticleRenderer
            guide={article}
            visibleGuides={items}
            relatedGuides={results}
          />
          {!article.content ? (
            <h2 className="sc-help-related-heading">Related guides</h2>
          ) : null}
        </>
      ) : (
        <>
          <strong>ShopCity Help Centre</strong>
          <h1>How can we help you?</h1>
          <label>
            <Search size={21} />
            <input
              aria-label="Search help articles"
              type="search"
              placeholder="Search help articles…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <h2>Browse by role</h2>
          <div className="sc-help-cards">
            {categories
              .filter((c) => items.some((g) => g.category === c))
              .map((c) => {
                const Icon = icons[c];
                return (
                  <button
                    key={c}
                    aria-pressed={filter === c}
                    onClick={() => setFilter(filter === c ? undefined : c)}
                  >
                    <Icon />
                    <b>{labels[c]}</b>
                    <small>{summaries[c]}</small>
                  </button>
                );
              })}
          </div>
          <h2 aria-live="polite">
            {query.trim()
              ? 'Search results (' + results.length + ')'
              : filter
                ? labels[filter] + ' guides'
                : 'Help articles'}
          </h2>
          {!results.length && (
            <p>No matching articles. Try another word or clear the filters.</p>
          )}
          {(query || filter) && (
            <button
              className="sc-help-reset"
              onClick={() => {
                setQuery('');
                setFilter(undefined);
              }}
            >
              View all guides
            </button>
          )}
        </>
      )}
      {(!article || !article.content) &&
        results.map((g) => (
          <Link
            className="sc-help-row"
            key={g.category + g.slug}
            href={'/help/' + g.category + '/' + g.slug}
          >
            <FileText size={19} />
            <span>
              {g.title}
              {showRoleSubtitle ? (
                <small>{labels[g.category]} guide</small>
              ) : null}
            </span>
            <ChevronRight size={17} />
          </Link>
        ))}
      <footer>
        <Headset size={21} />
        Need more help? Contact your ShopCity administrator.
      </footer>
    </section>
  );
}
