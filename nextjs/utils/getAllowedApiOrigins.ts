import appConfig from 'configs/app';

// Collects the set of origins (scheme + host + port) that the Next.js proxy
// (pages/api/proxy.ts) is allowed to forward requests to.
//
// The proxy picks its target host from the user-controlled 'x-endpoint' header
// (and a protocol-relative request path could override the default base host),
// which would otherwise allow server-side request forgery (CWE-918) — e.g.
// fetching cloud metadata or internal services and returning the body. To prevent
// that, the resolved request origin is checked against this allow-list, which is
// derived solely from server-side configuration:
//   - the instance API endpoint (config.api)
//   - every configured feature API endpoint (config.features[*].api)
function toOrigin(endpoint: unknown): string | undefined {
  if (typeof endpoint !== 'string' || !endpoint) {
    return undefined;
  }

  try {
    return new URL(endpoint).origin;
  } catch {
    // ignore endpoints that are not valid URLs
    return undefined;
  }
}

let cache: Set<string> | undefined;

export default function getAllowedApiOrigins(): Set<string> {
  if (cache) {
    return cache;
  }

  const endpoints: Array<unknown> = [ appConfig.api.endpoint ];
  for (const feature of Object.values(appConfig.features)) {
    endpoints.push((feature as { api?: { endpoint?: unknown } })?.api?.endpoint);
  }

  cache = new Set(
    endpoints
      .map(toOrigin)
      .filter((origin): origin is string => Boolean(origin)),
  );

  return cache;
}
