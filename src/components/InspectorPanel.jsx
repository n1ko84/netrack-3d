import React, { useMemo, useState } from 'react';
import { DEVICE_CATALOG, LINK_TYPES } from '../data/presets';
import { isIpInSubnet, isValidIpv4, parseCidr } from '../utils/networkMath';

export default function InspectorPanel({
  nodes,
  links,
  vlans,
  selectedNode,
  diagnostics,
  onSelectNode,
  onUpdateNode,
  onDeleteNode,
  onDeleteLink,
  onQuickTrace,
}) {
  const [tab, setTab] = useState('device'); // device | vlans | health
  const [calcInput, setCalcInput] = useState('10.10.20.53/24');

  const calcResult = useMemo(() => parseCidr(calcInput), [calcInput]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const vlanMap = useMemo(() => new Map(vlans.map((v) => [v.id, v])), [vlans]);

  const selectedVlan = selectedNode ? vlanMap.get(selectedNode.vlanId) : null;
  const ipValid = selectedNode ? isValidIpv4(selectedNode.ip) : true;
  const ipMatchesSubnet =
    selectedNode && selectedVlan && selectedNode.type !== 'isp'
      ? isIpInSubnet(selectedNode.ip, selectedVlan.cidr)
      : true;

  const attachedLinks = selectedNode
    ? links.filter((l) => l.from === selectedNode.id || l.to === selectedNode.id)
    : [];

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;

  return (
    <aside className="right-panel" aria-label="Network Inspector">
      <div className="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'device'}
          className={`panel-tab ${tab === 'device' ? 'is-active' : ''}`}
          onClick={() => setTab('device')}
        >
          Device
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'vlans'}
          className={`panel-tab ${tab === 'vlans' ? 'is-active' : ''}`}
          onClick={() => setTab('vlans')}
        >
          VLAN / CIDR
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'health'}
          className={`panel-tab ${tab === 'health' ? 'is-active' : ''}`}
          onClick={() => setTab('health')}
        >
          Health ({diagnostics.length})
        </button>
      </div>

      <div className="panel-scroll">
        {tab === 'device' && selectedNode && (
          <>
            <div className="card-box">
              <div className="kv-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: '14px' }}>{selectedNode.name}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    {DEVICE_CATALOG[selectedNode.type]?.label || selectedNode.type}
                  </div>
                </div>
                <span className={`status-pill ${selectedNode.status === 'offline' ? 'offline' : 'online'}`}>
                  ● {selectedNode.status === 'offline' ? 'OFFLINE' : 'ONLINE'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                <button
                  type="button"
                  className="noc-btn"
                  style={{ flex: 1 }}
                  onClick={() =>
                    onUpdateNode(selectedNode.id, {
                      status: selectedNode.status === 'offline' ? 'online' : 'offline',
                    })
                  }
                >
                  {selectedNode.status === 'offline' ? '⚡ Power On' : '⏻ Simulate Outage'}
                </button>
                <button
                  type="button"
                  className="noc-btn primary"
                  onClick={() => onQuickTrace(selectedNode.id)}
                  title="Run animated 3D traceroute to this device"
                >
                  Trace Path
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="node-hostname">
                Hostname
              </label>
              <input
                id="node-hostname"
                className="noc-input"
                value={selectedNode.name}
                onChange={(e) => onUpdateNode(selectedNode.id, { name: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="node-ip">
                IPv4 Address
              </label>
              <input
                id="node-ip"
                className="noc-input"
                value={selectedNode.ip}
                onChange={(e) => onUpdateNode(selectedNode.id, { ip: e.target.value })}
                style={{
                  borderColor: !ipValid ? 'var(--red)' : !ipMatchesSubnet ? 'var(--amber)' : undefined,
                }}
              />
              {!ipValid && (
                <span style={{ fontSize: '11px', color: '#f87171' }}>Invalid IPv4 format (e.g. 10.10.20.15)</span>
              )}
              {ipValid && !ipMatchesSubnet && selectedVlan && (
                <span style={{ fontSize: '11px', color: '#fbbf24' }}>
                  Outside {selectedVlan.name} ({selectedVlan.cidr})
                </span>
              )}
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="node-vlan">
                VLAN / Subnet
              </label>
              <select
                id="node-vlan"
                className="noc-select"
                value={selectedNode.vlanId}
                onChange={(e) => onUpdateNode(selectedNode.id, { vlanId: e.target.value })}
              >
                {vlans.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.cidr})
                  </option>
                ))}
              </select>
            </div>

            <div className="card-box">
              <div className="field-label">System &amp; Running Services</div>
              <div className="kv-row">
                <span className="kv-key">OS / Firmware</span>
                <span className="kv-val">{selectedNode.os || DEVICE_CATALOG[selectedNode.type]?.defaultOs}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Grid Coords</span>
                <span className="kv-val">
                  X:{selectedNode.x.toFixed(1)} Z:{selectedNode.z.toFixed(1)}
                </span>
              </div>
              <div className="chip-wrap" style={{ marginTop: '4px' }}>
                {(selectedNode.services || []).map((svc) => (
                  <span key={svc} className="service-chip">
                    {svc}
                  </span>
                ))}
              </div>
              {selectedNode.notes && (
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '4px' }}>
                  {selectedNode.notes}
                </div>
              )}
            </div>

            <div className="card-box">
              <div className="field-label">Physical Links ({attachedLinks.length})</div>
              {attachedLinks.length === 0 ? (
                <div style={{ fontSize: '11.5px', color: 'var(--text-dim)' }}>
                  No cables connected. Switch to Link mode to connect this node.
                </div>
              ) : (
                attachedLinks.map((lk) => {
                  const peerId = lk.from === selectedNode.id ? lk.to : lk.from;
                  const peer = nodeMap.get(peerId);
                  const style = LINK_TYPES[lk.type] || LINK_TYPES.lan;
                  return (
                    <div key={lk.id} className="kv-row">
                      <span style={{ fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="hw-dot" style={{ background: style.color }} />
                        <span>{peer?.name || peerId}</span>
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                          {lk.latencyMs}ms
                        </span>
                        <button
                          type="button"
                          className="noc-btn danger"
                          style={{ height: '20px', padding: '0 6px', fontSize: '10px' }}
                          onClick={() => onDeleteLink(lk.id)}
                          title="Disconnect cable"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {nodes.length > 2 && (
              <button type="button" className="noc-btn danger" onClick={() => onDeleteNode(selectedNode.id)}>
                Remove Device from Rack
              </button>
            )}
          </>
        )}

        {tab === 'device' && !selectedNode && (
          <div className="card-box" style={{ color: 'var(--text-muted)' }}>
            Click any 3D hardware node in the viewport to inspect its IP, VLAN, services, and cables.
          </div>
        )}

        {tab === 'vlans' && (
          <>
            <div className="field-label">Active VLAN Subnets</div>
            {vlans.map((v) => {
              const info = parseCidr(v.cidr);
              const count = nodes.filter((n) => n.vlanId === v.id).length;
              return (
                <div key={v.id} className="card-box" style={{ borderLeft: `3px solid ${v.color}` }}>
                  <div className="kv-row">
                    <span style={{ fontWeight: 700, fontSize: '12px' }}>{v.name}</span>
                    <button
                      type="button"
                      className="noc-btn"
                      style={{ height: '20px', padding: '0 6px', fontSize: '10px' }}
                      onClick={() => setCalcInput(v.cidr)}
                    >
                      Inspect
                    </button>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">CIDR Block</span>
                    <span className="kv-val">{v.cidr}</span>
                  </div>
                  {info && (
                    <>
                      <div className="kv-row">
                        <span className="kv-key">Usable Range</span>
                        <span className="kv-val" style={{ fontSize: '10.5px' }}>
                          {info.firstHost} – {info.lastHost}
                        </span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-key">Allocated Hosts</span>
                        <span className="kv-val">
                          {count} / {info.usableHosts}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            <div className="card-box">
              <div className="field-label">Live IPv4 CIDR / Subnet Calculator</div>
              <input
                className="noc-input"
                value={calcInput}
                onChange={(e) => setCalcInput(e.target.value)}
                placeholder="e.g. 192.168.10.42/26"
                aria-label="CIDR input"
              />
              {calcResult ? (
                <>
                  <div className="kv-row">
                    <span className="kv-key">Network ID</span>
                    <span className="kv-val">{calcResult.network}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Subnet Mask</span>
                    <span className="kv-val">{calcResult.mask}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Wildcard</span>
                    <span className="kv-val">{calcResult.wildcard}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Broadcast</span>
                    <span className="kv-val">{calcResult.broadcast}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Usable Hosts</span>
                    <span className="kv-val" style={{ color: 'var(--emerald)' }}>
                      {calcResult.usableHosts.toLocaleString()}
                    </span>
                  </div>
                  <div className="binary-box">
                    <div>IP:   {calcResult.binaryIp}</div>
                    <div>MASK: {calcResult.binaryMask}</div>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '11px', color: '#f87171' }}>
                  Enter valid CIDR notation like 10.10.20.0/24 or 172.16.4.0/26.
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'health' && (
          <>
            <div className="card-box">
              <div className="kv-row">
                <span className="kv-key">Topology Health</span>
                <span
                  className={`status-pill ${errorCount > 0 ? 'offline' : 'online'}`}
                >
                  {errorCount > 0 ? `${errorCount} ERROR(S)` : diagnostics.length > 0 ? 'WARNINGS' : 'ALL HEALTHY'}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Active Nodes</span>
                <span className="kv-val">
                  {nodes.filter((n) => n.status !== 'offline').length} / {nodes.length}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Active Cables</span>
                <span className="kv-val">{links.length}</span>
              </div>
            </div>

            {diagnostics.length === 0 ? (
              <div className="card-box" style={{ color: '#34d399', fontSize: '12px' }}>
                ✓ Zero IP conflicts, zero subnet mismatches, and all hardware nodes are online and linked!
              </div>
            ) : (
              diagnostics.map((issue, idx) => (
                <button
                  key={`${issue.nodeId}-${idx}`}
                  type="button"
                  className={`diag-item ${issue.severity}`}
                  onClick={() => {
                    onSelectNode(issue.nodeId);
                    setTab('device');
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '2px' }}>{issue.title}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{issue.detail}</div>
                </button>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  );
}
