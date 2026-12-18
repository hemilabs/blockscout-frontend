import { getPreliminaryMediaType } from './utils';

describe('getPreliminaryMediaType', () => {
  it.each([
    [ 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'image' ],
    [ 'data:video/mp4;base64,AAAA', 'video' ],
    [ 'data:text/html,<html></html>', 'html' ],
    [ 'data:text/html;base64,PGh0bWw+PC9odG1sPg==', 'html' ],
  ])('classifies a data URI by its MIME type: %s', (url, expected) => {
    expect(getPreliminaryMediaType(url)).toBe(expected);
  });

  it('trusts the data URI MIME type over a trailing file extension', () => {
    expect(getPreliminaryMediaType('data:text/html,<a href="x.png">x.png')).toBe('html');
  });

  it.each([
    [ 'https://example.com/1.png', 'image' ],
    [ 'https://example.com/1.webp', 'image' ],
    [ 'https://example.com/1.avif', 'image' ],
    [ 'https://example.com/1.mp4', 'video' ],
  ])('classifies an http(s) URL by its file extension: %s', (url, expected) => {
    expect(getPreliminaryMediaType(url)).toBe(expected);
  });

  it.each([
    'https://example.com/animation',
    'data:application/json,{}',
  ])('leaves an unrecognised URL unclassified: %s', (url) => {
    expect(getPreliminaryMediaType(url)).toBeUndefined();
  });
});
