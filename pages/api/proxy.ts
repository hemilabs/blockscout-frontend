import _pick from 'lodash/pick';
import _pickBy from 'lodash/pickBy';
import type { NextApiRequest, NextApiResponse } from 'next';

import fetchFactory from 'nextjs/utils/fetchProxy';
import getAllowedApiOrigins from 'nextjs/utils/getAllowedApiOrigins';

import appConfig from 'configs/app';
import isNeedProxy from 'lib/api/isNeedProxy';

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

  const url = new URL(
    nextReq.url.replace(/^\/node-api\/proxy/, ''),
    nextReq.headers['x-endpoint']?.toString() || appConfig.api.endpoint,
  );

  // Guard against SSRF (CWE-918): the target host comes from the user-controlled
  // 'x-endpoint' header (or a protocol-relative request path), so only forward to
  // origins that are present in the server-side configuration.
  if (!getAllowedApiOrigins().has(url.origin)) {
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
