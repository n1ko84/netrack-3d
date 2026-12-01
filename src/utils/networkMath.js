/**
 * Pure IPv4 CIDR subnetting, VLAN validation, topology diagnostics,
 * and shortest-path routing engine for NetRack 3D.
 */

export function isValidIpv4(ip) {
  if (typeof ip !== 'string') return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function ipToInt(ip) {
  if (!isValidIpv4(ip)) return null;
  const [a, b, c, d] = ip.trim().split('.').map(Number);
  return (((a << 24) >>> 0) + ((b << 16) >>> 0) + ((c << 8) >>> 0) + d) >>> 0;
}

export function intToIp(num) {
  const n = num >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function intToBinaryOctets(num) {
  const n = num >>> 0;
  return [
    ((n >>> 24) & 255).toString(2).padStart(8, '0'),
    ((n >>> 16) & 255).toString(2).padStart(8, '0'),
    ((n >>> 8) & 255).toString(2).padStart(8, '0'),
    (n & 255).toString(2).padStart(8, '0'),
  ].join('.');
}

export function parseCidr(cidrStr) {
  if (typeof cidrStr !== 'string') return null;
  const trimmed = cidrStr.trim();
  const [ipPart, prefixPart] = trimmed.split('/');
  if (!isValidIpv4(ipPart) || prefixPart === undefined) return null;
  if (!/^\d{1,2}$/.test(prefixPart)) return null;

  const prefix = Number(prefixPart);
  if (prefix < 0 || prefix > 32) return null;

  const ipInt = ipToInt(ipPart);
  const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);

  let usableHosts = Math.max(0, totalAddresses - 2);
  let firstHostInt = networkInt + 1;
  let lastHostInt = broadcastInt - 1;

  if (prefix === 32) {
    usableHosts = 1;
    firstHostInt = networkInt;
    lastHostInt = networkInt;
  } else if (prefix === 31) {
    usableHosts = 2;
    firstHostInt = networkInt;
    lastHostInt = broadcastInt;
  }

  return {
    cidr: `${intToIp(networkInt)}/${prefix}`,
    inputIp: ipPart.trim(),
    prefix,
    mask: intToIp(maskInt),
    wildcard: intToIp(wildcardInt),
    network: intToIp(networkInt),
    broadcast: intToIp(broadcastInt),
    firstHost: intToIp(firstHostInt),
    lastHost: intToIp(lastHostInt),
    totalAddresses,
    usableHosts,
    networkInt,
    broadcastInt,
    maskInt,
    binaryIp: intToBinaryOctets(ipInt),
    binaryMask: intToBinaryOctets(maskInt),
  };
}

export function isIpInSubnet(ip, cidrStr) {
  const ipInt = ipToInt(ip);
  const parsed = parseCidr(cidrStr);
  if (ipInt === null || !parsed) return false;
  return ((ipInt & parsed.maskInt) >>> 0) === parsed.networkInt;
}

export function suggestFreeIp(vlanCidr, existingNodes) {
  const parsed = parseCidr(vlanCidr);
  if (!parsed) return '192.168.1.50';
  const used = new Set(existingNodes.map((n) => n.ip?.trim()));

  // Start allocating from .10 to leave low addresses for gateways/switches
  const start = Math.min(parsed.networkInt + 10, parsed.broadcastInt - 1);
  for (let candidate = start; candidate < parsed.broadcastInt; candidate++) {
    const ip = intToIp(candidate);
    if (!used.has(ip)) return ip;
  }
  for (let candidate = parsed.networkInt + 2; candidate < start; candidate++) {
    const ip = intToIp(candidate);
    if (!used.has(ip)) return ip;
  }
  return parsed.firstHost;
}

/**
 * Shortest-path routing across online nodes using BFS.
 * Respects online/offline status so taking down a router or switch breaks routes!
 */
export function computeRoute(sourceId, targetId, nodes, links) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const src = nodeMap.get(sourceId);
  const dst = nodeMap.get(targetId);

  if (!src || !dst) {
    return { reachable: false, reason: 'Invalid source or destination node.', hops: [], linkIds: [], totalLatencyMs: 0 };
  }
  if (src.status === 'offline') {
    return { reachable: false, reason: `Source ${src.name} is offline.`, hops: [], linkIds: [], totalLatencyMs: 0 };
  }
  if (dst.status === 'offline') {
    return { reachable: false, reason: `Destination ${dst.name} (${dst.ip}) is unreachable (offline).`, hops: [], linkIds: [], totalLatencyMs: 0 };
  }
  if (sourceId === targetId) {
    return { reachable: true, hops: [src], linkIds: [], totalLatencyMs: 0.1, crossVlan: false };
  }

  // Build adjacency list over online links & nodes
  const adj = new Map();
  for (const l of links) {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    if (!a || !b || a.status === 'offline' || b.status === 'offline') continue;
    if (!adj.has(l.from)) adj.set(l.from, []);
    if (!adj.has(l.to)) adj.set(l.to, []);
    adj.get(l.from).push({ next: l.to, link: l });
    adj.get(l.to).push({ next: l.from, link: l });
  }

  const queue = [[sourceId, []]];
  const visited = new Set([sourceId]);

  while (queue.length > 0) {
    const [curr, pathLinks] = queue.shift();
    const neighbors = adj.get(curr) || [];
    for (const { next, link } of neighbors) {
      if (visited.has(next)) continue;
      const nextLinks = [...pathLinks, link];
      if (next === targetId) {
        // Reconstruct ordered hop node IDs
        const hopIds = [sourceId];
        let walker = sourceId;
        for (const lk of nextLinks) {
          walker = lk.from === walker ? lk.to : lk.from;
          hopIds.push(walker);
        }
        const hops = hopIds.map((id) => nodeMap.get(id));
        const totalLatencyMs = Number(
          nextLinks.reduce((sum, lk) => sum + (lk.latencyMs || 0.8), 0).toFixed(2),
        );
        const crossVlan = src.vlanId !== dst.vlanId;
        const passedRouter = hops.some((h) => h.type === 'router' || h.type === 'isp');

        return {
          reachable: true,
          hops,
          linkIds: nextLinks.map((lk) => lk.id),
          totalLatencyMs,
          crossVlan,
          routedViaGateway: crossVlan && passedRouter,
        };
      }
      visited.add(next);
      queue.push([next, nextLinks]);
    }
  }

  return {
    reachable: false,
    reason: `No active L2/L3 path between ${src.name} and ${dst.name}. Check cables or offline nodes.`,
    hops: [],
    linkIds: [],
    totalLatencyMs: 0,
  };
}

/**
 * Live network diagnostics: duplicate IPs, invalid IPs, subnet mismatches,
 * offline devices, and isolated nodes.
 */
export function runNetworkDiagnostics(nodes, links, vlans) {
  const issues = [];
  const vlanMap = new Map(vlans.map((v) => [v.id, v]));
  const ipBuckets = new Map();
  const linkDegree = new Map(nodes.map((n) => [n.id, 0]));

  for (const l of links) {
    if (linkDegree.has(l.from)) linkDegree.set(l.from, linkDegree.get(l.from) + 1);
    if (linkDegree.has(l.to)) linkDegree.set(l.to, linkDegree.get(l.to) + 1);
  }

  for (const node of nodes) {
    const ip = (node.ip || '').trim();
    if (!isValidIpv4(ip)) {
      issues.push({
        severity: 'error',
        nodeId: node.id,
        title: `Invalid IPv4 on ${node.name}`,
        detail: `"${ip || '(empty)'}" is not a valid IPv4 address.`,
      });
    } else {
      if (!ipBuckets.has(ip)) ipBuckets.set(ip, []);
      ipBuckets.get(ip).push(node);

      const vlan = vlanMap.get(node.vlanId);
      if (vlan && node.type !== 'isp' && !isIpInSubnet(ip, vlan.cidr)) {
        issues.push({
          severity: 'warn',
          nodeId: node.id,
          title: `Subnet mismatch on ${node.name}`,
          detail: `${ip} is outside ${vlan.name} (${vlan.cidr}).`,
        });
      }
    }

    if (node.status === 'offline') {
      issues.push({
        severity: 'warn',
        nodeId: node.id,
        title: `${node.name} is offline`,
        detail: `Traffic traversing ${node.name} will drop until powered back on.`,
      });
    }

    if ((linkDegree.get(node.id) || 0) === 0) {
      issues.push({
        severity: 'info',
        nodeId: node.id,
        title: `${node.name} is disconnected`,
        detail: 'No Ethernet or Fiber cable attached. Use Link mode to connect.',
      });
    }
  }

  for (const [ip, list] of ipBuckets.entries()) {
    if (list.length > 1) {
      issues.push({
        severity: 'error',
        nodeId: list[0].id,
        title: `Duplicate IP conflict: ${ip}`,
        detail: `Shared by ${list.map((n) => n.name).join(' & ')}.`,
      });
    }
  }

  return issues;
}
