import type { NextApiRequest, NextApiResponse } from 'next';
import nodeFetch from 'node-fetch';

import { httpLogger } from 'nextjs/utils/logger';
import { assertPublicHttpUrl, publicOnlyAgent } from 'nextjs/utils/ssrfGuard';

import metrics from 'lib/monitoring/metrics';
import getQueryParamString from 'lib/router/getQueryParamString';

const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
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
    // data: URIs are decoded in-process by node-fetch (no network egress, so no SSRF risk); the
    // public-address guard applies only to real network requests. Without this, inline html/video
    // NFT animation URLs would be rejected and fall back to the static image.
    const response = /^data:/i.test(url.trim()) ?
      await nodeFetch(url, { method: 'HEAD', signal: controller.signal }) :
      await headPublicUrl(url, controller.signal);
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
