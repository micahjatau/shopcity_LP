import {
  guideForPath,
  guides,
  guidesVisibleTo,
  searchGuides,
} from '../app/(shell)/help/guides';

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
