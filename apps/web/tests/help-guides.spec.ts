/** @jest-environment node */

import { headers } from 'next/headers';
import { GET as sessionRequest } from '../app/api/v1/[...path]/route';
import HelpPage from '../app/(shell)/help/[[...path]]/page';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import GuideArticleRenderer from '../app/(shell)/help/article-renderer';
import {
  guideForPath,
  guideSearchText,
  guides,
  guidesVisibleTo,
  searchGuides,
} from '../app/(shell)/help/guides';

jest.mock('next/headers', () => ({ headers: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
jest.mock('../app/api/v1/[...path]/route', () => ({ GET: jest.fn() }));
jest.mock('../app/(shell)/help/viewer', () => ({
  __esModule: true,
  default: () => null,
}));

const mockedHeaders = jest.mocked(headers);
const mockedSessionRequest = jest.mocked(sessionRequest);

function sessionResponse(status: number, role?: string): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: jest.fn().mockResolvedValue({ data: { user: { role } } }),
  } as unknown as Response;
}

function helpPage(path?: string[]) {
  return HelpPage({ params: Promise.resolve({ path }) });
}

const expectedGuideTitles = [
  ['cashier', 'overview', 'Use the cashier overview'],
  ['cashier', 'find-customer', 'Find a customer'],
  ['cashier', 'registration-access', 'Customer registration access'],
  ['cashier', 'capture-purchase', 'Capture a purchase'],
  ['cashier', 'redeem-credit', 'Redeem loyalty credit'],
  ['cashier', 'transactions', 'Check a recent transaction'],
  ['cashier', 'sync-queue', 'Review offline purchases'],
  ['supervisor', 'overview', 'Use the supervisor overview'],
  ['supervisor', 'cards', 'Review an issued loyalty card'],
  ['supervisor', 'approvals', 'Review pending approvals'],
  ['supervisor', 'devices', 'Review branch POS devices'],
  ['supervisor', 'reports', 'Read a branch report'],
  ['supervisor', 'customers', 'Register or review a customer'],
  ['supervisor', 'flagged-activity', 'Review flagged activity'],
  ['supervisor', 'transactions', 'Review branch transactions'],
  ['supervisor', 'assign-card', 'Assign a loyalty card'],
  ['admin', 'overview', 'Use the administrator overview'],
  ['admin', 'users', 'Review staff access'],
  ['admin', 'devices', 'Pair a POS device'],
  ['admin', 'cards', 'Manage and assign loyalty cards'],
  ['admin', 'audit', 'Review audit activity'],
  ['admin', 'branches', 'Manage branches'],
  ['admin', 'policies', 'Review loyalty policies'],
  ['admin', 'adjustments', 'Submit a credit or debit adjustment'],
  ['admin', 'transactions', 'Review all transactions'],
  ['admin', 'approvals', 'Review approvals'],
  ['admin', 'fraud', 'Review fraud activity'],
  ['admin', 'operations', 'Use the operations workspace'],
  ['admin', 'reports', 'Review reports'],
  ['admin', 'customers', 'Manage customer records'],
] as const;

const roleGuidePaths = (['CASHIER', 'SUPERVISOR', 'ADMIN'] as const).flatMap(
  (role) =>
    guides.map((guide) => ({
      role,
      path: [guide.category, guide.slug],
      allowed:
        role === 'ADMIN' ||
        guide.category === 'cashier' ||
        (role === 'SUPERVISOR' && guide.category === 'supervisor'),
    })),
);

describe('Help Centre guide access and search', () => {
  it('preserves all 30 guide identifiers and titles and uses structured content', () => {
    expect(guides).toHaveLength(30);
    expect(
      guides.map(({ category, slug, title }) => [category, slug, title]),
    ).toEqual(expectedGuideTitles);
    expect(
      guides.every(
        (guide) =>
          guide.steps.length === 0 &&
          guide.content !== undefined &&
          guide.content.steps.length >= 1,
      ),
    ).toBe(true);
    expect(
      new Set(guides.map((guide) => `${guide.category}/${guide.slug}`)).size,
    ).toBe(30);
  });

  it('limits each role to its exact authorized guide count', () => {
    expect(guidesVisibleTo('CASHIER')).toHaveLength(7);
    expect(guidesVisibleTo('SUPERVISOR')).toHaveLength(16);
    expect(guidesVisibleTo('ADMIN')).toHaveLength(30);
    expect(
      guidesVisibleTo('CASHIER').every((guide) => guide.category === 'cashier'),
    ).toBe(true);
    expect(
      guidesVisibleTo('SUPERVISOR').some((guide) => guide.category === 'admin'),
    ).toBe(false);
  });

  it.each(roleGuidePaths)(
    'maps $role direct path $path to the correct access decision',
    ({ role, path, allowed }) => {
      const expected = guides.find(
        (guide) => guide.category === path[0] && guide.slug === path[1],
      );
      expect(guideForPath(role, path)).toBe(allowed ? expected : undefined);
    },
  );

  it('rejects malformed or unknown article paths', () => {
    expect(guideForPath('ADMIN', ['admin'])).toBeUndefined();
    expect(
      guideForPath('ADMIN', ['admin', 'policies', 'extra']),
    ).toBeUndefined();
    expect(guideForPath('ADMIN', ['admin', 'missing-guide'])).toBeUndefined();
  });

  it('searches structured paragraphs, lists, tables, callouts, and sections within the role scope', () => {
    const purchase = guides.find(
      (guide) =>
        guide.category === 'cashier' && guide.slug === 'capture-purchase',
    );
    const approval = guides.find(
      (guide) => guide.category === 'admin' && guide.slug === 'approvals',
    );
    const policy = guides.find(
      (guide) => guide.category === 'admin' && guide.slug === 'policies',
    );
    expect(purchase).toBeDefined();
    expect(approval).toBeDefined();
    expect(policy).toBeDefined();
    expect(
      searchGuides(guidesVisibleTo('CASHIER'), 'receipt number'),
    ).toContain(purchase);
    expect(
      searchGuides(guidesVisibleTo('ADMIN'), 'financial decision'),
    ).toContain(approval);
    expect(
      searchGuides(guidesVisibleTo('ADMIN'), 'policy changed elsewhere'),
    ).toContain(policy);
    expect(
      searchGuides(guidesVisibleTo('SUPERVISOR'), 'policy changed elsewhere'),
    ).toEqual([]);
  });
});

describe('Cashier Help Centre workflow content', () => {
  const cashierArticles = Object.fromEntries(
    guides
      .filter((guide) => guide.category === 'cashier')
      .map((guide) => [guide.slug, guide]),
  );

  it('retains the seven existing cashier article URLs and titles', () => {
    expect(
      Object.fromEntries(
        Object.entries(cashierArticles).map(([slug, guide]) => [
          slug,
          guide.title,
        ]),
      ),
    ).toEqual({
      overview: 'Use the cashier overview',
      'find-customer': 'Find a customer',
      'registration-access': 'Customer registration access',
      'capture-purchase': 'Capture a purchase',
      'redeem-credit': 'Redeem loyalty credit',
      transactions: 'Check a recent transaction',
      'sync-queue': 'Review offline purchases',
    });
    expect(
      Object.values(cashierArticles).every((guide) =>
        Boolean(guide.content && guide.content.steps.length >= 3),
      ),
    ).toBe(true);
    expect(
      Object.values(cashierArticles)
        .filter((guide) => guide.content)
        .map((guide) => guide.slug),
    ).toEqual([
      'overview',
      'find-customer',
      'registration-access',
      'capture-purchase',
      'redeem-credit',
      'transactions',
      'sync-queue',
    ]);
  });

  it('documents the implemented cashier controls, validations, and outcomes', () => {
    const text = (slug: string) => guideSearchText(cashierArticles[slug]);

    expect(text('overview')).toContain('Receipts loaded');
    expect(text('overview')).toContain('View today’s transactions');
    expect(text('find-customer')).toContain('Recent customers');
    expect(text('find-customer')).toContain('View profile');
    expect(text('find-customer')).not.toContain('at least two characters');
    expect(text('registration-access')).toContain('unavailable');

    expect(text('capture-purchase')).toContain('Receipt date & time');
    expect(text('capture-purchase')).toContain('Confirm & Add Credit');
    expect(text('capture-purchase')).toContain('saved locally for sync');
    expect(text('capture-purchase')).toContain('Estimated ShopCity credit');
    expect(text('capture-purchase')).not.toContain('already used this week');

    expect(text('redeem-credit')).toContain('Basket subtotal (₦)');
    expect(text('redeem-credit')).toContain('Customer can redeem up to');
    expect(text('redeem-credit')).toContain('Confirm redemption');
    expect(text('redeem-credit')).toContain('Card number');
    expect(text('redeem-credit')).toContain(
      'The requested redemption exceeds the current calculated maximum',
    );
    expect(text('redeem-credit')).toContain('Awaiting approval');

    expect(text('transactions')).toContain('today’s cashier activity');
    expect(text('transactions')).toContain('Minimum purchase amount in naira');
    expect(text('sync-queue')).toContain('Sync eligible records');
    expect(text('sync-queue')).toContain('Retry now');
    expect(text('sync-queue')).toContain('Use the existing saved record');
    expect(text('sync-queue')).toContain(
      'not only the rows visible under the current search or status filter',
    );
    expect(
      searchGuides(
        [cashierArticles['capture-purchase']],
        'saved locally for sync',
      ),
    ).toHaveLength(1);
    expect(
      searchGuides([cashierArticles['capture-purchase']], 'receipt date time'),
    ).toHaveLength(1);
  });

  it('renders structured sections, distinct steps, tables, bold controls, and callouts', () => {
    const markup = renderToStaticMarkup(
      createElement(GuideArticleRenderer, {
        guide: cashierArticles['capture-purchase'],
      }),
    );
    const visibleText = markup
      .replace(/<[^>]*>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ');

    expect(markup).toContain(
      '<h2 id="sc-help-before-you-begin-title">Before you begin</h2>',
    );
    expect(markup).toContain('aria-label="Step 1: Find customer"');
    expect(markup).toContain('aria-label="Step 4: Review"');
    expect(markup).toContain('<strong>Capture Purchase</strong>');
    expect(markup).toContain('<strong>Confirm &amp; Add Credit</strong>');
    expect(markup).toContain('<table class="sc-help-table">');
    expect(markup).toContain('sc-help-callout--warning');
    expect(markup).toContain('sc-help-callout--info');
    expect(visibleText).toContain('Saved locally for sync');
    expect(visibleText).toContain('Estimated ShopCity credit');
    expect(visibleText).not.toContain('Receipt number *');
    expect(markup).not.toContain('Expected outcome');
    expect(markup).not.toContain('—');
    expect(markup).not.toContain('**');
  });

  it('keeps simple guides simple and puts purchase checks before their actions', () => {
    const renderGuide = (slug: string) =>
      renderToStaticMarkup(
        createElement(GuideArticleRenderer, {
          guide: cashierArticles[slug],
        }),
      );
    const overviewMarkup = renderGuide('overview');
    const findCustomerMarkup = renderGuide('find-customer');
    expect(overviewMarkup).not.toContain('<table class="sc-help-table">');
    expect(overviewMarkup).not.toContain('sc-help-callout--');
    expect(findCustomerMarkup).not.toContain('<table class="sc-help-table">');

    const purchaseMarkup = renderGuide('capture-purchase');
    const receiptStart = purchaseMarkup.indexOf(
      'aria-label="Step 3: Receipt details"',
    );
    const reviewStart = purchaseMarkup.indexOf('aria-label="Step 4: Review"');
    const receiptDetails = purchaseMarkup.slice(receiptStart, reviewStart);
    expect(receiptDetails.indexOf('</table>')).toBeLessThan(
      receiptDetails.lastIndexOf('Proceed'),
    );
    expect(receiptDetails).not.toContain('Receipt number *');
    expect(receiptDetails).not.toContain('Receipt amount (₦) *');
    expect(receiptDetails).not.toContain('Receipt date &amp; time *');

    const outcomesStart = purchaseMarkup.indexOf(
      'id="sc-help-section-outcomes"',
      reviewStart,
    );
    const review = purchaseMarkup.slice(reviewStart, outcomesStart);
    expect(review).toContain('<ul class="sc-help-article__list">');
    expect((review.match(/<li>/g) ?? []).length).toBe(9);
    expect(review.indexOf('sc-help-callout--warning')).toBeLessThan(
      review.indexOf('<strong>Confirm &amp; Add Credit</strong>'),
    );
  });

  it('adds role-scoped contents and previous, next, and related links', () => {
    const visibleGuides = guidesVisibleTo('CASHIER');
    const article = guideForPath('CASHIER', ['cashier', 'capture-purchase']);
    if (!article) throw new Error('Capture a purchase article is missing');
    const relatedGuides = visibleGuides.filter(
      (guide) =>
        guide.category === article.category && guide.slug !== article.slug,
    );
    const markup = renderToStaticMarkup(
      createElement(GuideArticleRenderer, {
        guide: article,
        visibleGuides,
        relatedGuides,
      }),
    );

    expect(markup).toContain('aria-label="On this page"');
    expect(markup).toContain('aria-current="location"');
    expect(markup).toContain('href="/help/cashier/registration-access"');
    expect(markup).toContain('href="/help/cashier/redeem-credit"');
    expect(markup).toContain('href="/help/cashier/find-customer"');
    expect(markup).not.toContain('/help/admin/');
    expect(markup).not.toContain('<small>');
  });

  it.each(['CASHIER', 'SUPERVISOR', 'ADMIN'] as const)(
    'keeps every article navigation link within the %s role grant',
    (role) => {
      const visibleGuides = guidesVisibleTo(role);
      for (const article of visibleGuides) {
        const relatedGuides = visibleGuides.filter(
          (guide) =>
            guide.category === article.category && guide.slug !== article.slug,
        );
        const markup = renderToStaticMarkup(
          createElement(GuideArticleRenderer, {
            guide: article,
            visibleGuides,
            relatedGuides,
          }),
        );
        const helpLinks = [
          ...markup.matchAll(
            /href="\/help\/(cashier|supervisor|admin)\/([^"]+)"/g,
          ),
        ];
        for (const [, category, slug] of helpLinks) {
          expect(guideForPath(role, [category, slug])).toBeDefined();
        }
      }
    },
  );

  it('keeps the legacy ordered-list renderer available for compatibility', () => {
    const legacyGuide = {
      category: 'supervisor' as const,
      slug: 'legacy-fallback',
      title: 'Legacy fallback',
      keywords: 'compatibility',
      steps: [
        'First legacy step.',
        'Second legacy step.',
        'Third legacy step.',
      ],
    };
    const markup = renderToStaticMarkup(
      createElement(GuideArticleRenderer, { guide: legacyGuide }),
    );

    expect(markup).toContain('<ol class="sc-help-legacy-steps">');
    expect(markup).toContain(legacyGuide.steps[0]);
  });
});

describe('Help Centre page session and route authorization', () => {
  beforeEach(() => {
    mockedHeaders.mockReset();
    mockedHeaders.mockResolvedValue(
      new Headers() as Awaited<ReturnType<typeof headers>>,
    );
    mockedSessionRequest.mockReset();
  });

  it.each(['CASHIER', 'SUPERVISOR', 'ADMIN'] as const)(
    'loads only authorized guide content for %s',
    async (role) => {
      mockedSessionRequest.mockResolvedValue(sessionResponse(200, role));

      const page = await helpPage();
      const props = (page as { props: { items: unknown[]; article?: unknown } })
        .props;

      expect(props.items).toEqual(guidesVisibleTo(role));
      expect(props.article).toBeUndefined();
      expect(mockedSessionRequest).toHaveBeenCalledTimes(1);
    },
  );

  it.each(roleGuidePaths)(
    'applies the server route gate for $role at $path',
    async ({ role, path, allowed }) => {
      mockedSessionRequest.mockResolvedValue(sessionResponse(200, role));

      if (!allowed) {
        await expect(helpPage([...path])).rejects.toThrow('NOT_FOUND');
        return;
      }

      const page = await helpPage([...path]);
      const props = (page as { props: { article?: { slug: string } } }).props;
      expect(props.article?.slug).toBe(path[1]);
    },
  );

  it('redirects an unauthenticated session to login', async () => {
    const response = sessionResponse(401);
    mockedSessionRequest.mockResolvedValue(response);

    await expect(helpPage()).rejects.toThrow('REDIRECT:/login');
    expect(response.json).not.toHaveBeenCalled();
  });

  it('fails closed for unsupported roles and upstream errors', async () => {
    mockedSessionRequest.mockResolvedValue(sessionResponse(200, 'OWNER'));
    await expect(helpPage()).rejects.toThrow('NOT_FOUND');

    mockedSessionRequest.mockResolvedValue(sessionResponse(503));
    await expect(helpPage()).rejects.toThrow('NOT_FOUND');
  });

  it('forwards only the session and trusted navigation headers to the BFF', async () => {
    mockedHeaders.mockResolvedValue(
      new Headers({
        cookie: 'session=synthetic',
        origin: 'https://web-preview.example.test',
        referer: 'https://web-preview.example.test/help',
        authorization: 'Bearer should-not-forward',
      }) as Awaited<ReturnType<typeof headers>>,
    );
    mockedSessionRequest.mockResolvedValue(sessionResponse(200, 'CASHIER'));

    await helpPage();

    const request = mockedSessionRequest.mock.calls[0][0];
    expect(request.headers.get('cookie')).toBe('session=synthetic');
    expect(request.headers.get('origin')).toBe(
      'https://web-preview.example.test',
    );
    expect(request.headers.get('referer')).toBe(
      'https://web-preview.example.test/help',
    );
    expect(request.headers.get('authorization')).toBeNull();
  });
});
