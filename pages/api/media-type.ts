import type { NextApiRequest, NextApiResponse } from 'next';
import nodeFetch from 'node-fetch';

import { httpLogger } from 'nextjs/utils/logger';
import { assertPublicHttpUrl, publicOnlyAgent } from 'nextjs/utils/ssrfGuard';

import metrics from 'lib/monitoring/metrics';
import getQueryParamString from 'lib/router/getQueryParamString';

const TIMEOUT_MS = 10_000;
// Legitimate media often sits behind several hops (link shortener -> canonical host -> regional
// CDN -> signed object URL, or chained IPFS gateways), so allow a generous budget. Each hop is
// still re-validated against the SSRF guard below, so a larger budget carries no SSRF risk.
const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = [ 301, 302, 303, 307, 308 ];

// The URL comes from the client (ultimately from NFT metadata, which anyone can set), so every hop
// is checked to point at a public address before it is requested. Redirects are followed manually
// so that each Location is validated too.
async function headPublicUrl(input: string, signal: AbortSignal) {
  let url = assertPublicHttpUrl(input);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await nodeFetch(url.toString(), { method: 'HEAD', redirect: 'manual', signal, agent: publicOnlyAgent });
    const location = response.headers.get('location');

    if (!REDIRECT_STATUSES.includes(response.status) || !location) {
      return response;
    }

    url = assertPublicHttpUrl(new URL(location, url));
  }

  throw new Error('Too many redirects');
}

export default async function mediaTypeHandler(req: NextApiRequest, res: NextApiResponse) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const url = getQueryParamString(req.query.url);

    const end = metrics?.apiRequestDuration.startTimer();
    // Only http(s) network requests reach here: inline data: URIs are resolved on the client in
    // getPreliminaryMediaType and never hit this endpoint.
    const response = await headPublicUrl(url, controller.signal);
    const duration = end?.({ route: '/media-type', code: response.status });

    if (response.status !== 200) {
      httpLogger.logger.error({ message: 'API fetch', url, code: response.status, duration });
      throw new Error();
    }

    const contentType = response.headers.get('content-type');
    const mediaType = (() => {
      if (contentType?.startsWith('video')) {
        return 'video';
      }

      if (contentType?.startsWith('image')) {
        return 'image';
      }

      if (contentType?.startsWith('text/html')) {
        return 'html';
      }
    })();
    httpLogger.logger.info({ message: 'API fetch', url, code: response.status, duration });

    res.status(200).json({ type: mediaType });
  } catch (error) {
    res.status(200).json({ type: undefined });
  } finally {
    clearTimeout(timeout);
  }
}
