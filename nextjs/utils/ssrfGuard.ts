// Guards for server-side requests to user-supplied URLs (e.g. NFT media URLs that come from token metadata).
// They make sure such requests only ever reach public internet addresses, never loopback, private networks,
// link-local ranges (incl. cloud metadata endpoints) or other reserved ranges reachable from inside the cluster.
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';

const BLOCKED_SUBNETS: Array<[ string, number, 'ipv4' | 'ipv6' ]> = [
  [ '0.0.0.0', 8, 'ipv4' ], // "this" network
  [ '10.0.0.0', 8, 'ipv4' ], // private
  [ '100.64.0.0', 10, 'ipv4' ], // carrier-grade NAT
  [ '127.0.0.0', 8, 'ipv4' ], // loopback
  [ '169.254.0.0', 16, 'ipv4' ], // link-local, cloud metadata
  [ '172.16.0.0', 12, 'ipv4' ], // private
  [ '192.0.0.0', 24, 'ipv4' ], // IETF protocol assignments
  [ '192.0.2.0', 24, 'ipv4' ], // documentation
  [ '192.88.99.0', 24, 'ipv4' ], // 6to4 relay anycast
  [ '192.168.0.0', 16, 'ipv4' ], // private
  [ '198.18.0.0', 15, 'ipv4' ], // benchmarking
  [ '198.51.100.0', 24, 'ipv4' ], // documentation
  [ '203.0.113.0', 24, 'ipv4' ], // documentation
  [ '224.0.0.0', 4, 'ipv4' ], // multicast
  [ '240.0.0.0', 4, 'ipv4' ], // reserved, broadcast
  [ '::', 96, 'ipv6' ], // IPv4-compatible (deprecated), incl. unspecified ::, loopback ::1 and forms like ::127.0.0.1
  // IPv4-mapped addresses (::ffff:0:0/96) are rejected in isBlockedAddress instead: net.BlockList applies
  // such a rule to every plain IPv4 address as well, which would block all of them.
  [ '64:ff9b::', 96, 'ipv6' ], // NAT64
  [ '64:ff9b:1::', 48, 'ipv6' ], // local-use NAT64
  [ '100::', 64, 'ipv6' ], // discard-only
  [ '2001:2::', 48, 'ipv6' ], // benchmarking
  [ '2001:db8::', 32, 'ipv6' ], // documentation
  [ '2002::', 16, 'ipv6' ], // 6to4, can embed any IPv4 address
  [ '3fff::', 20, 'ipv6' ], // documentation
  [ 'fc00::', 7, 'ipv6' ], // unique local
  [ 'fe80::', 10, 'ipv6' ], // link-local
  [ 'fec0::', 10, 'ipv6' ], // site-local (deprecated)
  [ 'ff00::', 8, 'ipv6' ], // multicast
];

const blockList = new net.BlockList();
BLOCKED_SUBNETS.forEach(([ address, prefix, type ]) => blockList.addSubnet(address, prefix, type));

export class SsrfBlockedError extends Error {
  code = 'ESSRFBLOCKED';
}

export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 0) {
    return true;
  }

  if (family === 6) {
    let canonical: string;
    try {
      // canonical form, e.g. 0:0:0:0:0:ffff:127.0.0.1 -> ::ffff:7f00:1
      canonical = new URL(`http://[${ address }]/`).hostname.slice(1, -1);
    } catch (error) {
      // e.g. addresses with a zone index (fe80::1%eth0); never public
      return true;
    }
    if (canonical.startsWith('::ffff:')) {
      return true;
    }
    return blockList.check(canonical, 'ipv6');
  }

  return blockList.check(address, 'ipv4');
}

// Rejects anything but plain http(s) URLs and URLs whose host is a literal non-public IP address.
// Hostnames are checked later, at connection time, by `guardedLookup`.
export function assertPublicHttpUrl(input: string | URL): URL {
  const url = new URL(input);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SsrfBlockedError(`Unsupported protocol ${ url.protocol }`);
  }

  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new SsrfBlockedError(`Refusing to request non-public address ${ host }`);
  }

  return url;
}

// DNS lookup that refuses to hand non-public addresses to the socket. It runs for every connection,
// so a hostname that resolves (or later re-resolves, i.e. DNS rebinding) to an internal address is rejected too.
export const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, '', 0);
      return;
    }

    if (addresses.length === 0 || addresses.some(({ address }) => isBlockedAddress(address))) {
      callback(new SsrfBlockedError(`Refusing to connect to non-public address for ${ hostname }`), '', 0);
      return;
    }

    if (options.all) {
      callback(null, addresses);
      return;
    }

    callback(null, addresses[0].address, addresses[0].family);
  });
};

const httpAgent = new http.Agent({ lookup: guardedLookup });
const httpsAgent = new https.Agent({ lookup: guardedLookup });

// For node-fetch's `agent` option; it is called for every request, including each redirect hop.
export function publicOnlyAgent(url: URL): http.Agent {
  return url.protocol === 'https:' ? httpsAgent : httpAgent;
}
