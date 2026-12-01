import React, { useEffect, useRef, useState } from 'react';
import { computeRoute, parseCidr } from '../utils/networkMath';

export default function NocConsole({
  nodes,
  links,
  vlans,
  diagnostics,
  logs,
  onAppendLogs,
  onClearLogs,
  onTriggerTrace,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [cmd, setCmd] = useState('');
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  const findNode = (query) => {
    if (!query) return null;
    const q = query.toLowerCase();
    return (
      nodes.find((n) => n.ip === q) ||
      nodes.find((n) => n.name.toLowerCase() === q) ||
      nodes.find((n) => n.name.toLowerCase().includes(q)) ||
      nodes.find((n) => n.type.toLowerCase() === q)
    );
  };

  const runTraceBetween = (src, dst) => {
    if (!src || !dst) {
      onAppendLogs([{ tone: 'err', text: 'Could not find matching source or target node. Run "arp -a" to list hosts.' }]);
      return;
    }
    const route = computeRoute(src.id, dst.id, nodes, links);
    if (!route.reachable) {
      onAppendLogs([
        { tone: 'info', text: `traceroute ${src.name} -> ${dst.name} (${dst.ip})` },
        { tone: 'err', text: `  * * * Request timed out: ${route.reason}` },
      ]);
      onTriggerTrace(null);
      return;
    }

    onTriggerTrace({ id: Date.now(), hops: route.hops, linkIds: route.linkIds });
    let cumulative = 0;
    const out = [
      {
        tone: 'info',
        text: `traceroute to ${dst.name} (${dst.ip}) from ${src.name} (${src.ip}), ${route.hops.length - 1} hop(s)`,
      },
    ];
    route.hops.forEach((hop, idx) => {
      if (idx > 0) {
        const lk = links.find((l) => l.id === route.linkIds[idx - 1]);
        cumulative = Number((cumulative + (lk?.latencyMs || 0.5)).toFixed(2));
      }
      out.push({
        tone: idx === route.hops.length - 1 ? 'ok' : '',
        text: `  ${String(idx + 1).padStart(2, ' ')}  ${hop.name.padEnd(18)} ${hop.ip.padEnd(16)} ${cumulative.toFixed(2)} ms`,
      });
    });
    if (route.crossVlan) {
      out.push({ tone: 'warn', text: `  [L3] Inter-VLAN traffic traversed ${src.vlanId} -> ${dst.vlanId} (${route.totalLatencyMs} ms RTT)` });
    }
    onAppendLogs(out);
  };

  const handleRunCommand = (raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const [base, ...args] = trimmed.split(/\s+/);
    const verb = base.toLowerCase();

    if (verb === 'clear' || verb === 'cls') {
      onClearLogs();
      return;
    }

    const header = { tone: 'dim', text: `noc@netrack:~$ ${trimmed}` };

    if (verb === 'help') {
      onAppendLogs([
        header,
        { tone: 'info', text: 'Commands:' },
        { text: '  ping <host|ip>              Simulate ping + 3D packet trace from workstation' },
        { text: '  traceroute <src> <dst>      Trace hop-by-hop route between any two nodes' },
        { text: '  subnet <cidr>               Calculate IPv4 network, broadcast, mask & binary' },
        { text: '  arp -a                      List all nodes, IPs, VLANs & link status' },
        { text: '  ip route                    Show VLAN routing table' },
        { text: '  diag                        Run live topology diagnostics' },
        { text: '  clear                       Clear console output' },
      ]);
      return;
    }

    if (verb === 'ping') {
      const dst = findNode(args[0]);
      const src = nodes.find((n) => n.type === 'workstation') || nodes[nodes.length - 1];
      onAppendLogs([header]);
      runTraceBetween(src, dst);
      return;
    }

    if (verb === 'traceroute' || verb === 'trace') {
      onAppendLogs([header]);
      if (args.length >= 2) {
        runTraceBetween(findNode(args[0]), findNode(args[1]));
      } else if (args.length === 1) {
        const src = nodes.find((n) => n.type === 'workstation') || nodes[nodes.length - 1];
        runTraceBetween(src, findNode(args[0]));
      } else {
        onAppendLogs([{ tone: 'warn', text: 'Usage: traceroute <source> <target> (e.g. traceroute arch isp)' }]);
      }
      return;
    }

    if (verb === 'subnet' || verb === 'cidr') {
      const parsed = parseCidr(args[0] || '');
      if (!parsed) {
        onAppendLogs([header, { tone: 'err', text: 'Usage: subnet 10.10.20.0/24' }]);
      } else {
        onAppendLogs([
          header,
          { tone: 'ok', text: `CIDR ${parsed.cidr}  |  Mask: ${parsed.mask}  |  Usable Hosts: ${parsed.usableHosts}` },
          { text: `  Range: ${parsed.firstHost} - ${parsed.lastHost}  (Broadcast: ${parsed.broadcast})` },
          { tone: 'dim', text: `  Bits:  ${parsed.binaryMask}` },
        ]);
      }
      return;
    }

    if (verb === 'arp') {
      onAppendLogs([
        header,
        { tone: 'info', text: 'HOSTNAME            IP ADDRESS       VLAN       STATUS' },
        ...nodes.map((n) => ({
          tone: n.status === 'offline' ? 'err' : '',
          text: `${n.name.padEnd(20)}${n.ip.padEnd(17)}${n.vlanId.padEnd(11)}${n.status.toUpperCase()}`,
        })),
      ]);
      return;
    }

    if (verb === 'ip') {
      onAppendLogs([
        header,
        { tone: 'info', text: 'VLAN ID     CIDR SUBNET         NAME' },
        ...vlans.map((v) => ({
          text: `${v.id.padEnd(12)}${v.cidr.padEnd(20)}${v.name}`,
        })),
      ]);
      return;
    }

    if (verb === 'diag') {
      if (diagnostics.length === 0) {
        onAppendLogs([header, { tone: 'ok', text: '✓ Diagnostics clean: 0 IP conflicts, 0 subnet errors.' }]);
      } else {
        onAppendLogs([
          header,
          ...diagnostics.map((d) => ({
            tone: d.severity === 'error' ? 'err' : 'warn',
            text: `[${d.severity.toUpperCase()}] ${d.title} — ${d.detail}`,
          })),
        ]);
      }
      return;
    }

    onAppendLogs([header, { tone: 'err', text: `Unknown command "${verb}". Type "help" for available commands.` }]);
  };

  const quickTracePreset = (targetType) => {
    const src = nodes.find((n) => n.type === 'workstation') || nodes[nodes.length - 1];
    const dst = nodes.find((n) => n.type === targetType) || nodes[0];
    setCollapsed(false);
    runTraceBetween(src, dst);
  };

  return (
    <section className={`noc-console ${collapsed ? 'is-collapsed' : ''}`} aria-label="Live Network Telemetry Console">
      <header className="console-header">
        <div className="console-title">
          <span className="console-title-dot">●</span>
          <span>NETWORK CONSOLE // PING &amp; TRACEROUTE</span>
        </div>
        <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <button
            type="button"
            className="noc-btn"
            style={{ height: '22px', fontSize: '10.5px' }}
            onClick={() => quickTracePreset('isp')}
          >
            Trace: PC → WAN
          </button>
          <button
            type="button"
            className="noc-btn"
            style={{ height: '22px', fontSize: '10.5px' }}
            onClick={() => quickTracePreset('pihole')}
          >
            Trace: PC → Pi-hole
          </button>
          <button
            type="button"
            className="noc-btn"
            style={{ height: '22px', fontSize: '10.5px' }}
            onClick={() => {
              setCollapsed(false);
              handleRunCommand('diag');
            }}
          >
            Diagnostics
          </button>
          <button
            type="button"
            className="noc-btn"
            style={{ height: '22px', fontSize: '10.5px' }}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? '▲ Expand' : '▼ Collapse'}
          </button>
        </div>
      </header>

      {!collapsed && (
        <>
          <div ref={scrollRef} className="console-body">
            {logs.map((entry, idx) => (
              <div key={idx} className={`console-line ${entry.tone || ''}`}>
                {entry.text}
              </div>
            ))}
          </div>
          <div className="console-input-row">
            <span className="console-prompt">noc@netrack:~$</span>
            <input
              className="console-input"
              value={cmd}
              onChange={(e) => setCmd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleRunCommand(cmd);
                  setCmd('');
                }
              }}
              placeholder='Type "ping pihole", "traceroute arch isp", "subnet 10.10.20.0/26", or "help"...'
              spellCheck={false}
              aria-label="NOC console command"
            />
          </div>
        </>
      )}
    </section>
  );
}
