import _pick from 'lodash/pick';
import _pickBy from 'lodash/pickBy';
import type { NextApiRequest, NextApiResponse } from 'next';
import type { Response } from 'node-fetch';

import fetchFactory from 'nextjs/utils/fetchProxy';
import getAllowedApiOrigins from 'nextjs/utils/getAllowedApiOrigins';

import appConfig from 'configs/app';
import isNeedProxy from 'lib/api/isNeedProxy';

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = [ 301, 302, 303, 307, 308 ];

const handler = async(nextReq: NextApiRequest, nextRes: NextApiResponse) => {
  // This Next.js proxy exists only to work around CORS-with-credentials in local
  // development (see isNeedProxy). It must never run in deployed environments, where
  // it would be an unauthenticated SSRF primitive.
  if (!isNeedProxy()) {
    nextRes.status(404).json({ error: 'Not found' });
    return;
  }

  if (!nextReq.url) {
    nextRes.status(500).json({ error: 'no url provided' });
    return;
  }

  const fetch = fetchFactory(nextReq);
  const init = _pickBy(_pick(nextReq, [ 'body', 'method' ]), Boolean);

  // Guard against SSRF (CWE-918): the target host comes from the user-controlled
  // 'x-endpoint' header (or a protocol-relative request path), so only forward to
  // origins that are present in the server-side configuration. Redirects are followed
  // manually and each hop's Location is re-validated against the same allowlist, so an
  // allowed upstream cannot bounce the request to an internal address.
  let targetUrl = new URL(
    nextReq.url.replace(/^\/node-api\/proxy/, ''),
    nextReq.headers['x-endpoint']?.toString() || appConfig.api.endpoint,
  );
  let apiRes: Response;
  for (let hop = 0; ; hop++) {
    if (!getAllowedApiOrigins().has(targetUrl.origin)) {
      nextRes.status(403).json({ error: 'Requested endpoint is not allowed' });
      return;
    }

    apiRes = await fetch(targetUrl.toString(), { ...init, redirect: 'manual' });

    const location = apiRes.headers.get('location');
    if (!REDIRECT_STATUSES.includes(apiRes.status) || !location) {
      break;
    }

    if (hop >= MAX_REDIRECTS) {
      nextRes.status(502).json({ error: 'Too many redirects' });
      return;
    }

    targetUrl = new URL(location, targetUrl);
  }

  // proxy some headers from API
  const requestId = apiRes.headers.get('x-request-id');
  requestId && nextRes.setHeader('x-request-id', requestId);

  const setCookie = apiRes.headers.raw()['set-cookie'];
  setCookie?.forEach((value) => {
    nextRes.appendHeader('set-cookie', value);
  });
  nextRes.setHeader('content-type', apiRes.headers.get('content-type') || '');

  nextRes.status(apiRes.status).send(apiRes.body);
};

export default handler;

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '100mb',
    },
  },
};
