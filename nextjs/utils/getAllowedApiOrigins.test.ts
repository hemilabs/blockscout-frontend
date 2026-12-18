import getAllowedApiOrigins from './getAllowedApiOrigins';

jest.mock('configs/app', () => ({
  __esModule: true,
  'default': {
    api: { endpoint: 'https://core.example.com' },
    features: {
      stats: { api: { endpoint: 'https://stats.example.com:8443' } },
      nameService: { api: { endpoint: 'https://names.example.com' } },
      // invalid endpoint should be ignored, not throw
      broken: { api: { endpoint: 'not-a-url' } },
      // feature without an api should be ignored
      disabled: { isEnabled: false },
      // feature with an api object but no endpoint should be ignored
      noEndpoint: { api: {} },
      // feature whose api.endpoint is explicitly undefined should be ignored
      undefinedEndpoint: { api: { endpoint: undefined } },
      // null / undefined feature values should be ignored, not throw
      nullFeature: null,
      missingFeature: undefined,
    },
  },
}));

describe('getAllowedApiOrigins', () => {
  it('collects origins from the instance API and every feature API', () => {
    const origins = getAllowedApiOrigins();

    expect(origins.has('https://core.example.com')).toBe(true);
    expect(origins.has('https://stats.example.com:8443')).toBe(true);
    expect(origins.has('https://names.example.com')).toBe(true);
  });

  it('ignores endpoints that are not valid URLs and features without an api', () => {
    const origins = getAllowedApiOrigins();

    expect([ ...origins ].some((origin) => origin.includes('not-a-url'))).toBe(false);
  });

  it('ignores null/undefined features and features whose api has no endpoint, without throwing', () => {
    const origins = getAllowedApiOrigins();

    // only the three valid endpoints survive; every malformed/empty feature contributes nothing
    expect(origins.size).toBe(3);
  });

  it('rejects origins that are not present in the configuration (SSRF targets)', () => {
    const origins = getAllowedApiOrigins();

    expect(origins.has('http://169.254.169.254')).toBe(false);
    expect(origins.has('http://127.0.0.1:3000')).toBe(false);
    expect(origins.has('http://localhost:3000')).toBe(false);
    expect(origins.has('https://evil.example.com')).toBe(false);
  });
});
