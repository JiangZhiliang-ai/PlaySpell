import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BRAND_MARK_URL } from '../../shared/brandMark.js';
import { BRAND } from '../../shared/brand.js';
import { BrandMark } from './BrandMark';

describe('BrandMark', () => {
  it('renders the shared app icon as a decorative SVG by default', () => {
    const markup = renderToStaticMarkup(createElement(BrandMark));
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain(`src="${BRAND_MARK_URL}"`);
    expect(markup).toContain('alt=""');
  });

  it('can provide the brand as an accessible name on its own', () => {
    const label = `${BRAND.productName} ${BRAND.chineseName}`;
    const markup = renderToStaticMarkup(createElement(BrandMark, { size: 24, label }));
    expect(markup).toContain(`alt="${label}"`);
    expect(markup).toContain('width="24" height="24"');
    expect(markup).not.toContain('aria-hidden');
  });
});
