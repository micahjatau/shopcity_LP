/** @jest-environment node */

import { headers } from 'next/headers';
import { GET as sessionRequest } from '../app/api/v1/[...path]/route';
import HelpPage from '../app/(shell)/help/[[...path]]/page';
import {
  guideForPath,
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

describe('Help Centre guide access and search', () => {
  it('covers the three staff role categories with step-by-step articles', () => {
    expect(new Set(guides.map((guide) => guide.category))).toEqual(
      new Set(['cashier', 'supervisor', 'admin']),
    );
    expect(guides.length).toBeGreaterThan(11);
    expect(guides.every((guide) => guide.steps.length >= 3)).toBe(true);
    expect(
      new Set(guides.map((guide) => `${guide.category}/${guide.slug}`)).size,
    ).toBe(guides.length);
  });

  it('limits each role to the authorized guide set', () => {
    expect(
      guidesVisibleTo('CASHIER').every((guide) => guide.category === 'cashier'),
    ).toBe(true);
    expect(
      guidesVisibleTo('SUPERVISOR').some((guide) => guide.category === 'admin'),
    ).toBe(false);
    expect(guidesVisibleTo('ADMIN')).toHaveLength(guides.length);
  });

  it('rejects direct URLs for articles outside the role grant', () => {
    expect(guideForPath('CASHIER', ['admin', 'policies'])).toBeUndefined();
    expect(guideForPath('SUPERVISOR', ['admin', 'policies'])).toBeUndefined();
    expect(guideForPath('ADMIN', ['admin', 'policies'])?.slug).toBe('policies');
    expect(guideForPath('ADMIN', ['admin'])).toBeUndefined();
  });

  it('searches title, keywords, and steps without exposing other roles', () => {
    const cashierGuides = guidesVisibleTo('CASHIER');
    expect(searchGuides(cashierGuides, 'receipt').length).toBeGreaterThan(0);
    expect(searchGuides(cashierGuides, 'policies')).toEqual([]);
    expect(searchGuides(guidesVisibleTo('SUPERVISOR'), 'policies')).toEqual([]);
    expect(searchGuides(guidesVisibleTo('ADMIN'), 'policies')).toHaveLength(1);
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
      Object.values(cashierArticles).every((guide) => guide.steps.length >= 3),
    ).toBe(true);
  });

  it('documents the implemented cashier controls, validations, and outcomes', () => {
    const text = (slug: string) => cashierArticles[slug].steps.join(' ');

    expect(text('overview')).toContain('Receipts loaded');
    expect(text('overview')).toContain('View today’s transactions');
    expect(text('find-customer')).toContain('at least two characters');
    expect(text('find-customer')).toContain('View profile');
    expect(text('registration-access')).toContain('unavailable');

    expect(text('capture-purchase')).toContain('Receipt date & time');
    expect(text('capture-purchase')).toContain('Confirm & Add Credit');
    expect(text('capture-purchase')).toContain('saved locally for sync');
    expect(text('capture-purchase')).toContain('already used this week');

    expect(text('redeem-credit')).toContain('Basket subtotal (₦)');
    expect(text('redeem-credit')).toContain('Customer can redeem up to');
    expect(text('redeem-credit')).toContain('Confirm redemption');
    expect(text('redeem-credit')).toContain('Awaiting approval');

    expect(text('transactions')).toContain('today’s cashier activity');
    expect(text('transactions')).toContain('Minimum purchase amount in naira');
    expect(text('sync-queue')).toContain('Sync eligible records');
    expect(text('sync-queue')).toContain('Retry now');
    expect(text('sync-queue')).toContain(
      'Do not capture or redeem the same POS receipt again',
    );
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

  it.each([
    ['CASHIER', ['cashier', 'overview']],
    ['SUPERVISOR', ['supervisor', 'overview']],
    ['ADMIN', ['admin', 'policies']],
  ] as const)(
    'allows %s to open an authorized direct article URL',
    async (role, path) => {
      mockedSessionRequest.mockResolvedValue(sessionResponse(200, role));

      const page = await helpPage([...path]);
      const props = (page as { props: { article?: { slug: string } } }).props;

      expect(props.article?.slug).toBe(path[1]);
    },
  );

  it.each(['CASHIER', 'SUPERVISOR'] as const)(
    'rejects administrator article URLs for %s',
    async (role) => {
      mockedSessionRequest.mockResolvedValue(sessionResponse(200, role));

      await expect(helpPage(['admin', 'policies'])).rejects.toThrow(
        'NOT_FOUND',
      );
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
