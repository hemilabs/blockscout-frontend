import dns from 'dns';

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
    '::127.0.0.1',
    '::7f00:1',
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

  // The non-all overload (callback receives a single address + family) is the fallback path.
  test('returns a single address and family for a public host without { all: true }', async() => {
    const result = await new Promise<{ err: Error | null; address: unknown; family: unknown }>((resolve) => {
      guardedLookup('8.8.8.8', {}, (err, address, family) => resolve({ err, address, family }));
    });
    expect(result.err).toBeNull();
    expect(result.address).toBe('8.8.8.8');
    expect(result.family).toBe(4);
  });

  // Anti-rebinding: a multi-answer record that mixes a public and a private address must be refused
  // (the private one must not be handed to the socket).
  test('with { all: true } refuses when any of several resolved addresses is private', async() => {
    const spy = jest.spyOn(dns, 'lookup').mockImplementation(((
      _hostname: string,
      _options: unknown,
      callback: (err: Error | null, addresses: Array<{ address: string; family: number }>) => void,
    ) => {
      callback(null, [ { address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 } ]);
    }) as unknown as typeof dns.lookup);

    try {
      const error = await new Promise<Error | null>((resolve) => {
        guardedLookup('rebind.example.test', { all: true }, (err) => resolve(err));
      });
      expect(error).toBeInstanceOf(SsrfBlockedError);
    } finally {
      spy.mockRestore();
    }
  });
});
