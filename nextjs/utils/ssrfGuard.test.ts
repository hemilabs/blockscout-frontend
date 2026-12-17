import { assertPublicHttpUrl, guardedLookup, isBlockedAddress, SsrfBlockedError } from './ssrfGuard';

describe('isBlockedAddress', () => {
  test.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.70',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '2001:2::1',
    '3fff::1',
    '::ffff:127.0.0.1',
    '0:0:0:0:0:ffff:a9fe:a9fe',
    '::ffff:8.8.8.8',
    '64:ff9b::a9fe:a9fe',
    'fe80::1%eth0',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  test.each([
    '1.1.1.1',
    '8.8.8.8',
    '104.18.22.222',
    '2606:4700::6812:16de',
  ])('allows %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe('assertPublicHttpUrl', () => {
  test.each([
    'file:///etc/passwd',
    'ftp://example.com/a.png',
    'gopher://example.com/',
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]:3000/',
    'http://[::ffff:a9fe:a9fe]/',
    'http://[2001:2::1]/',
    'http://[3fff::1]/',
    // WHATWG URL parsing normalizes these to 127.0.0.1
    'http://2130706433/',
    'http://0x7f.1/',
  ])('rejects %s', (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
  });

  test.each([
    'https://ipfs.io/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
    'http://example.com:8080/image.png',
    'https://1.1.1.1/',
  ])('accepts %s', (url) => {
    expect(assertPublicHttpUrl(url).href).toBe(new URL(url).href);
  });
});

describe('guardedLookup', () => {
  test('refuses hostnames that resolve to loopback', async() => {
    const error = await new Promise<Error | null>((resolve) => {
      guardedLookup('localhost', {}, (err) => resolve(err));
    });
    expect(error).toBeInstanceOf(SsrfBlockedError);
  });

  // http.Agent calls lookup with { all: true } on Node 22, so this is the path production takes.
  test('with { all: true } returns the resolved addresses for a public host', async() => {
    const result = await new Promise<{ err: Error | null; addresses: unknown }>((resolve) => {
      guardedLookup('8.8.8.8', { all: true }, (err, addresses) => resolve({ err, addresses: addresses as unknown }));
    });
    expect(result.err).toBeNull();
    expect(result.addresses).toEqual([ { address: '8.8.8.8', family: 4 } ]);
  });

  test('with { all: true } refuses a blocked host', async() => {
    const error = await new Promise<Error | null>((resolve) => {
      guardedLookup('127.0.0.1', { all: true }, (err) => resolve(err));
    });
    expect(error).toBeInstanceOf(SsrfBlockedError);
  });
});
