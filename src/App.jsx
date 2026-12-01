import React, { useCallback, useMemo, useRef, useState } from 'react';
import { DEVICE_CATALOG, LINK_TYPES, PRESET_TOPOLOGIES } from './data/presets';
import { computeRoute, runNetworkDiagnostics, suggestFreeIp } from './utils/networkMath';
import TopologyViewport3D from './components/TopologyViewport3D';
import InspectorPanel from './components/InspectorPanel';
import NocConsole from './components/NocConsole';

function clonePreset(presetKey) {
  const src = PRESET_TOPOLOGIES[presetKey] || PRESET_TOPOLOGIES.homelab;
  return {
    vlans: src.vlans.map((v) => ({ ...v })),
    nodes: src.nodes.map((n) => ({ ...n, services: [...(n.services || [])] })),
    links: src.links.map((l) => ({ ...l })),
  };
}

export default function App() {
  const [presetKey, setPresetKey] = useState('homelab');
  const [visualStyle, setVisualStyle] = useState(() => {
    if (typeof window !== 'undefined' && window.location.hash.toLowerCase().includes('minimal')) {
      return 'minimal';
    }
    return 'pop';
  }); // 'pop' | 'minimal'
  const [topology, setTopology] = useState(() => clonePreset('homelab'));
  const [selectedNodeId, setSelectedNodeId] = useState('proxmox-01');
  const [interactionMode, setInteractionMode] = useState('select'); // select | move | link
  const [linkType, setLinkType] = useState('lan');
  const [linkSourceId, setLinkSourceId] = useState(null);
  const [showVlanRings, setShowVlanRings] = useState(true);
  const [animatePackets, setAnimatePackets] = useState(true);
  const [activeTrace, setActiveTrace] = useState(null);
  const [logs, setLogs] = useState([
    { tone: 'ok', text: 'NetRack 3D v1.0 initialized — Loaded "Niko\'s Proxmox Homelab" (8 nodes, 7 active links).' },
    { tone: 'dim', text: 'Tip: Click hardware to inspect, use "Move 3D" to drag gear, or click "Trace: PC → WAN" above.' },
  ]);

  const viewportRef = useRef(null);
  const importInputRef = useRef(null);

  const diagnostics = useMemo(
    () => runNetworkDiagnostics(topology.nodes, topology.links, topology.vlans),
    [topology],
  );

  const selectedNode = useMemo(
    () => topology.nodes.find((n) => n.id === selectedNodeId) || null,
    [topology.nodes, selectedNodeId],
  );

  const appendLogs = useCallback((entries) => {
    setLogs((prev) => [...prev.slice(-80), ...entries]);
  }, []);

  const handleLoadPreset = (key) => {
    const cloned = clonePreset(key);
    setPresetKey(key);
    setTopology(cloned);
    setSelectedNodeId(cloned.nodes[0]?.id || null);
    setLinkSourceId(null);
    setActiveTrace(null);
    appendLogs([
      { tone: 'info', text: `Loaded preset topology: "${PRESET_TOPOLOGIES[key].name}" (${cloned.nodes.length} nodes).` },
    ]);
  };

  const handleUpdateNode = useCallback((nodeId, patch) => {
    setTopology((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    }));
  }, []);

  const handleMoveNode = useCallback((nodeId, x, z) => {
    setTopology((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, z } : n)),
    }));
  }, []);

  const handleSpawnDevice = (type) => {
    const meta = DEVICE_CATALOG[type] || DEVICE_CATALOG.proxmox;
    const defaultVlan =
      type === 'isp'
        ? topology.vlans[0]
        : type === 'router' || type === 'switch'
          ? topology.vlans[1] || topology.vlans[0]
          : topology.vlans[topology.vlans.length - 1];

    const ip = suggestFreeIp(defaultVlan.cidr, topology.nodes);
    const id = `${type}-${Date.now().toString(36).slice(-4)}`;
    const count = topology.nodes.filter((n) => n.type === type).length + 1;
    const angle = topology.nodes.length * 0.9;
    const x = Math.round(Math.cos(angle) * 4.5 * 2) / 2;
    const z = Math.round(Math.sin(angle) * 3.5 * 2) / 2;

    const newNode = {
      id,
      name: `${meta.short.toLowerCase().replace(/\s+/g, '-')}-0${count}`,
      type,
      ip,
      vlanId: defaultVlan.id,
      x,
      z,
      status: 'online',
      os: meta.defaultOs,
      services: [...meta.defaultServices],
      notes: 'Newly provisioned homelab device.',
    };

    // Auto-connect to nearest online switch or router if present
    const hub =
      topology.nodes.find((n) => n.type === 'switch' && n.status !== 'offline') ||
      topology.nodes.find((n) => n.type === 'router' && n.status !== 'offline');

    const newLinks = hub
      ? [
          ...topology.links,
          {
            id: `lk-${Date.now().toString(36)}`,
            from: hub.id,
            to: id,
            type: type === 'proxmox' || type === 'nas' ? 'trunk' : type === 'ap' ? 'wifi' : 'lan',
            latencyMs: 0.4,
            label: `Auto-Link to ${hub.name}`,
          },
        ]
      : topology.links;

    setTopology((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
      links: newLinks,
    }));
    setSelectedNodeId(id);
    appendLogs([
      {
        tone: 'ok',
        text: `+ Provisioned ${newNode.name} (${newNode.ip}) in ${defaultVlan.name}${hub ? ` → linked to ${hub.name}` : ''}.`,
      },
    ]);
  };

  const handleLinkNodes = useCallback(
    (sourceId, targetId) => {
      if (!targetId) {
        setLinkSourceId(sourceId);
        const src = topology.nodes.find((n) => n.id === sourceId);
        appendLogs([{ tone: 'info', text: `Link mode: selected source "${src?.name}". Now click destination node...` }]);
        return;
      }

      const exists = topology.links.some(
        (l) => (l.from === sourceId && l.to === targetId) || (l.from === targetId && l.to === sourceId),
      );
      setLinkSourceId(null);
      if (exists) {
        appendLogs([{ tone: 'warn', text: 'A cable already exists between those two nodes.' }]);
        return;
      }

      const style = LINK_TYPES[linkType] || LINK_TYPES.lan;
      const newLink = {
        id: `lk-${Date.now().toString(36)}`,
        from: sourceId,
        to: targetId,
        type: linkType,
        latencyMs: style.latencyMs,
        label: style.label,
      };
      setTopology((prev) => ({ ...prev, links: [...prev.links, newLink] }));
      const a = topology.nodes.find((n) => n.id === sourceId);
      const b = topology.nodes.find((n) => n.id === targetId);
      appendLogs([{ tone: 'ok', text: `Connected ${a?.name} <==[${style.label}]==> ${b?.name}.` }]);
    },
    [topology.nodes, topology.links, linkType, appendLogs],
  );

  const handleDeleteNode = (nodeId) => {
    const doomed = topology.nodes.find((n) => n.id === nodeId);
    setTopology((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      links: prev.links.filter((l) => l.from !== nodeId && l.to !== nodeId),
    }));
    setSelectedNodeId(null);
    setActiveTrace(null);
    appendLogs([{ tone: 'warn', text: `Removed device "${doomed?.name || nodeId}" and its attached cables.` }]);
  };

  const handleDeleteLink = (linkId) => {
    setTopology((prev) => ({
      ...prev,
      links: prev.links.filter((l) => l.id !== linkId),
    }));
    setActiveTrace(null);
  };

  const handleQuickTraceTo = (targetId) => {
    const src =
      topology.nodes.find((n) => n.type === 'workstation' && n.id !== targetId) ||
      topology.nodes.find((n) => n.id !== targetId);
    const dst = topology.nodes.find((n) => n.id === targetId);
    if (!src || !dst) return;

    const route = computeRoute(src.id, dst.id, topology.nodes, topology.links);
    if (!route.reachable) {
      setActiveTrace(null);
      appendLogs([{ tone: 'err', text: `Trace failed (${src.name} → ${dst.name}): ${route.reason}` }]);
      return;
    }

    setActiveTrace({ id: Date.now(), hops: route.hops, linkIds: route.linkIds });
    appendLogs([
      {
        tone: 'ok',
        text: `3D Packet Trace: ${route.hops.map((h) => h.name).join(' → ')} (${route.totalLatencyMs} ms RTT)`,
      },
    ]);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(topology, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netrack-topology-${presetKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
    appendLogs([{ tone: 'info', text: `Exported topology JSON (${topology.nodes.length} nodes).` }]);
  };

  const handleImportJson = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.links) || !Array.isArray(parsed.vlans)) {
          throw new Error('Missing nodes/links/vlans arrays');
        }
        setTopology(parsed);
        setSelectedNodeId(parsed.nodes[0]?.id || null);
        setActiveTrace(null);
        appendLogs([{ tone: 'ok', text: `Imported topology from ${file.name} (${parsed.nodes.length} nodes).` }]);
      } catch {
        appendLogs([{ tone: 'err', text: `Could not parse "${file.name}". Please import a valid NetRack JSON file.` }]);
      }
    };
    reader.readAsText(file);
  };

  const handleSnapPng = () => {
    const dataUrl = viewportRef.current?.capturePng();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `netrack-3d-${presetKey}.png`;
    a.click();
    appendLogs([{ tone: 'ok', text: 'Saved 3D topology render PNG snapshot!' }]);
  };

  const modeHint =
    interactionMode === 'move'
      ? 'MOVE MODE — Drag any 3D hardware unit across the rack floor'
      : interactionMode === 'link'
        ? linkSourceId
          ? 'LINK MODE — Click destination node to string cable'
          : 'LINK MODE — Click source node to start a cable'
        : 'INSPECT MODE — Click hardware to inspect • Drag empty space to orbit';

  return (
    <div className={`app-shell theme-${visualStyle}`}>
      {/* Top Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">NR</div>
          <div>
            <div className="brand-title">NetRack 3D</div>
            <div className="brand-sub">HOMELAB &amp; TOPOLOGY STUDIO</div>
          </div>
        </div>

        <div className="topbar-group">
          <select
            className="preset-select"
            value={presetKey}
            onChange={(e) => handleLoadPreset(e.target.value)}
            aria-label="Topology preset"
          >
            {Object.values(PRESET_TOPOLOGIES).map((p) => (
              <option key={p.id} value={p.id}>
                Preset: {p.name}
              </option>
            ))}
          </select>

          <div className="segmented" role="group" aria-label="Interaction mode">
            {[
              { id: 'select', label: 'Inspect' },
              { id: 'move', label: 'Move 3D' },
              { id: 'link', label: 'Link Cable' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                className={`seg-btn ${interactionMode === m.id ? 'is-active' : ''}`}
                onClick={() => {
                  setInteractionMode(m.id);
                  setLinkSourceId(null);
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="topbar-group">
          <div className="segmented" role="group" aria-label="Visual style">
            <button
              type="button"
              className={`seg-btn ${visualStyle === 'pop' ? 'is-active' : ''}`}
              onClick={() => setVisualStyle('pop')}
            >
              ★ Pop Art
            </button>
            <button
              type="button"
              className={`seg-btn ${visualStyle === 'minimal' ? 'is-active' : ''}`}
              onClick={() => setVisualStyle('minimal')}
            >
              ◻ Minimal
            </button>
          </div>
          <button type="button" className="noc-btn" onClick={handleExportJson}>
            Export
          </button>
          <button type="button" className="noc-btn" onClick={() => importInputRef.current?.click()}>
            Import
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={(e) => {
              handleImportJson(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button type="button" className="noc-btn primary" onClick={handleSnapPng}>
            Snap PNG
          </button>
        </div>
      </header>

      {/* Main 3-Column Studio Workspace */}
      <div className="workspace">
        {/* Left Hardware Provisioning Dock */}
        <aside className="left-dock" aria-label="Add Hardware Palette">
          <div>
            <div className="dock-section-title">Provision 3D Gear</div>
            <div className="hw-grid">
              {['router', 'switch', 'proxmox', 'pihole', 'nas', 'workstation', 'ap', 'isp'].map((type) => {
                const item = DEVICE_CATALOG[type];
                return (
                  <button
                    key={type}
                    type="button"
                    className="hw-btn"
                    onClick={() => handleSpawnDevice(type)}
                    title={`Add ${item.label}`}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <span className="hw-dot" style={{ background: item.accent }} />
                      <span>{item.short}</span>
                    </span>
                    <span style={{ color: 'var(--cyan)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>+</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="dock-section-title">New Cable Medium</div>
            <select
              className="noc-select"
              style={{ width: '100%' }}
              value={linkType}
              onChange={(e) => setLinkType(e.target.value)}
            >
              {Object.entries(LINK_TYPES).map(([id, lt]) => (
                <option key={id} value={id}>
                  {lt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="dock-section-title">Display Overlays</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <button
                type="button"
                className={`noc-btn ${showVlanRings ? 'is-active' : ''}`}
                onClick={() => setShowVlanRings((v) => !v)}
              >
                VLAN Rings: {showVlanRings ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                className={`noc-btn ${animatePackets ? 'is-active' : ''}`}
                onClick={() => setAnimatePackets((p) => !p)}
              >
                Packet Flow: {animatePackets ? 'LIVE' : 'PAUSED'}
              </button>
            </div>
          </div>

          <div style={{ marginTop: 'auto' }}>
            <div className="dock-section-title">Link Legend</div>
            <div className="legend-list">
              {Object.entries(LINK_TYPES).map(([id, lt]) => (
                <div key={id} className="legend-row">
                  <span className="legend-line" style={{ background: lt.color }} />
                  <span>{lt.label}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center 3D Viewport + Live Console */}
        <main className="center-stage">
          <div className="viewport-container">
            <TopologyViewport3D
              ref={viewportRef}
              nodes={topology.nodes}
              links={topology.links}
              vlans={topology.vlans}
              selectedNodeId={selectedNodeId}
              visualStyle={visualStyle}
              interactionMode={interactionMode}
              linkSourceId={linkSourceId}
              showVlanRings={showVlanRings}
              animatePackets={animatePackets}
              activeTrace={activeTrace}
              onSelectNode={setSelectedNodeId}
              onMoveNode={handleMoveNode}
              onLinkNodes={handleLinkNodes}
            />

            <div className="viewport-hud-top">
              <div className="hud-pill mode-banner">{modeHint}</div>
              <div className="hud-pill">
                <span style={{ color: 'var(--emerald)' }}>●</span>
                <span>
                  {topology.nodes.length} Nodes · {topology.links.length} Links · {topology.vlans.length} VLANs
                </span>
              </div>
            </div>

            <div className="viewport-hud-bottom">
              <div className="hud-cam-bar">
                {[
                  { id: 'iso', label: 'Iso' },
                  { id: 'top', label: 'Top-Down' },
                  { id: 'front', label: 'Front' },
                  { id: 'rack', label: 'Rack View' },
                ].map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    className="noc-btn"
                    style={{ height: '24px', fontSize: '11px' }}
                    onClick={() => viewportRef.current?.snapCamera(cam.id)}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <NocConsole
            nodes={topology.nodes}
            links={topology.links}
            vlans={topology.vlans}
            diagnostics={diagnostics}
            logs={logs}
            onAppendLogs={appendLogs}
            onClearLogs={() => setLogs([])}
            onTriggerTrace={setActiveTrace}
          />
        </main>

        {/* Right Tabbed NOC Inspector */}
        <InspectorPanel
          nodes={topology.nodes}
          links={topology.links}
          vlans={topology.vlans}
          selectedNode={selectedNode}
          diagnostics={diagnostics}
          onSelectNode={setSelectedNodeId}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={handleDeleteNode}
          onDeleteLink={handleDeleteLink}
          onQuickTrace={handleQuickTraceTo}
        />
      </div>
    </div>
  );
}
