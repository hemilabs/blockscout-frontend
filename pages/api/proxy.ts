import _pick from 'lodash/pick';
import _pickBy from 'lodash/pickBy';
import type { NextApiRequest, NextApiResponse } from 'next';

import fetchFactory from 'nextjs/utils/fetchProxy';

import appConfig from 'configs/app';
import isNeedProxy from 'lib/api/isNeedProxy';

// The dev proxy may only forward to the app's own configured service origins. Without this, the
// x-endpoint header (or a crafted request path) turns the proxy into an SSRF primitive against
// internal addresses whenever proxying is enabled. The allowed set mirrors the endpoints the client
// ever sets x-endpoint to (resource.endpoint), i.e. the main API plus each enabled feature's API.
function getAllowedOrigins(): Set<string> {
  const endpoints: Array<unknown> = [ appConfig.api.endpoint ];
  for (const feature of Object.values(appConfig.features)) {
    endpoints.push((feature as { api?: { endpoint?: unknown } })?.api?.endpoint);
  }

  const origins = new Set<string>();
  for (const endpoint of endpoints) {
    if (typeof endpoint !== 'string' || !endpoint) {
      continue;
    }
    try {
      origins.add(new URL(endpoint).origin);
    } catch (error) {
      // ignore malformed endpoint config
    }
  }
  return origins;
}

const handler = async(nextReq: NextApiRequest, nextRes: NextApiResponse) => {

  if (!isNeedProxy()) {
    nextRes.status(404).json({ error: 'Not found' });
    return;
  }

  if (!nextReq.url) {
    nextRes.status(500).json({ error: 'No url provided' });
    return;
  }

  const url = new URL(
    nextReq.url.replace(/^\/node-api\/proxy/, ''),
    nextReq.headers['x-endpoint']?.toString() || appConfig.api.endpoint,
  );

  if (!getAllowedOrigins().has(url.origin)) {
    nextRes.status(403).json({ error: 'Requested endpoint is not allowed' });
    return;
  }

  const apiRes = await fetchFactory(nextReq)(
    url.toString(),
    _pickBy(_pick(nextReq, [ 'body', 'method' ]), Boolean),
  );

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
