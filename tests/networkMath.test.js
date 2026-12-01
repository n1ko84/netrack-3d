import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRoute,
  isIpInSubnet,
  isValidIpv4,
  parseCidr,
  runNetworkDiagnostics,
  suggestFreeIp,
} from '../src/utils/networkMath.js';

test('parseCidr computes accurate /24 subnet properties', () => {
  const res = parseCidr('192.168.20.15/24');
  assert.equal(res.network, '192.168.20.0');
  assert.equal(res.broadcast, '192.168.20.255');
  assert.equal(res.mask, '255.255.255.0');
  assert.equal(res.wildcard, '0.0.0.255');
  assert.equal(res.firstHost, '192.168.20.1');
  assert.equal(res.lastHost, '192.168.20.254');
  assert.equal(res.usableHosts, 254);
});

test('parseCidr handles /30 point-to-point and /26 VLSM accurately', () => {
  const p2p = parseCidr('10.0.0.1/30');
  assert.equal(p2p.usableHosts, 2);
  assert.equal(p2p.firstHost, '10.0.0.1');
  assert.equal(p2p.lastHost, '10.0.0.2');
  assert.equal(p2p.broadcast, '10.0.0.3');

  const vlsm = parseCidr('172.16.4.70/26');
  assert.equal(vlsm.network, '172.16.4.64');
  assert.equal(vlsm.broadcast, '172.16.4.127');
  assert.equal(vlsm.usableHosts, 62);
});

test('isValidIpv4 and isIpInSubnet validate addresses cleanly', () => {
  assert.equal(isValidIpv4('10.10.20.5'), true);
  assert.equal(isValidIpv4('10.10.256.5'), false);
  assert.equal(isValidIpv4('not-an-ip'), false);
  assert.equal(isIpInSubnet('10.10.20.42', '10.10.20.0/24'), true);
  assert.equal(isIpInSubnet('10.10.30.42', '10.10.20.0/24'), false);
});

test('computeRoute finds shortest path and detects offline failures', () => {
  const nodes = [
    { id: 'pc', name: 'arch-pc', ip: '10.10.30.10', vlanId: 'vlan30', type: 'workstation', status: 'online' },
    { id: 'sw', name: 'core-sw', ip: '10.10.10.2', vlanId: 'vlan10', type: 'switch', status: 'online' },
    { id: 'rt', name: 'opnsense', ip: '10.10.10.1', vlanId: 'vlan10', type: 'router', status: 'online' },
    { id: 'pi', name: 'pihole', ip: '10.10.20.53', vlanId: 'vlan20', type: 'pihole', status: 'online' },
  ];
  const links = [
    { id: 'l1', from: 'pc', to: 'sw', latencyMs: 0.4 },
    { id: 'l2', from: 'sw', to: 'rt', latencyMs: 0.3 },
    { id: 'l3', from: 'sw', to: 'pi', latencyMs: 0.5 },
  ];

  const ok = computeRoute('pc', 'pi', nodes, links);
  assert.equal(ok.reachable, true);
  assert.deepEqual(
    ok.hops.map((h) => h.id),
    ['pc', 'sw', 'pi'],
  );
  assert.equal(ok.totalLatencyMs, 0.9);

  // Take down the core switch and verify route breaks
  const offlineNodes = nodes.map((n) => (n.id === 'sw' ? { ...n, status: 'offline' } : n));
  const broken = computeRoute('pc', 'pi', offlineNodes, links);
  assert.equal(broken.reachable, false);
});

test('runNetworkDiagnostics flags duplicate IPs and subnet mismatches', () => {
  const vlans = [{ id: 'v10', name: 'VLAN 10 MGMT', cidr: '10.10.10.0/24' }];
  const nodes = [
    { id: 'a', name: 'node-a', ip: '10.10.10.5', vlanId: 'v10', type: 'proxmox', status: 'online' },
    { id: 'b', name: 'node-b', ip: '10.10.10.5', vlanId: 'v10', type: 'pihole', status: 'online' },
    { id: 'c', name: 'node-c', ip: '192.168.99.9', vlanId: 'v10', type: 'nas', status: 'online' },
  ];
  const links = [{ id: 'l1', from: 'a', to: 'b' }];

  const issues = runNetworkDiagnostics(nodes, links, vlans);
  assert.ok(issues.some((i) => i.title.includes('Duplicate IP conflict')));
  assert.ok(issues.some((i) => i.title.includes('Subnet mismatch on node-c')));
  assert.ok(issues.some((i) => i.title.includes('node-c is disconnected')));
});

test('suggestFreeIp allocates an unused host inside CIDR', () => {
  const ip = suggestFreeIp('10.10.20.0/24', [{ ip: '10.10.20.10' }, { ip: '10.10.20.11' }]);
  assert.equal(ip, '10.10.20.12');
});
