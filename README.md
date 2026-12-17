# NetRack 3D — Interactive 3D Network & Homelab Topology Visualizer

An interactive **Three.js + React** 3D network architect, VLAN/CIDR validator, and live packet traceroute simulator built for homelabs, ICT networking labs,
 and infrastructure visualization.

## Features

- **Dual Visual Styles (`Pop Art` & `Minimal`)** — Switch live between **Pop Art Comic Neo-Brutalist** (cel-shaded `MeshToonMaterial` 3D hardware with black ink `EdgesGeometry` outlines, Ben-Day halftone dots, and comic speech-bubble badges) and **Architectural Minimal** (alabaster studio surfaces, 1px hairline borders, and matte ceramic/aluminum 3D hardware).
- **Procedural 3D Homelab Hardware Models** — Custom Three.js meshes with pulsing status LEDs, ports, rack rails, and floating telemetry badges for **OPNsense Firewall**, **Managed 24-Port Switch**, **Proxmox VE 2U Node**, **Pi-hole / Raspberry Pi PCB**, **TrueNAS 4-Bay Storage**, **Arch/Hyprland Workstation**, **Wi-Fi 6 AP**, and **ISP Fiber WAN**.
- **Interactive 3D Editing** — Click any device to inspect via raycasting, switch to **Move 3D** to drag hardware smoothly across the snapped rack floor, or use **Link Cable** to string live Fiber/10G Trunk/1G LAN/Wi-Fi connections.
- **Real IPv4 CIDR & VLAN Validation Engine** — Pure bitwise IPv4 subnet calculator (network ID, broadcast, subnet mask, wildcard, usable range, 32-bit binary mask) plus live diagnostics flagging duplicate IPs, subnet mismatches, offline nodes, and disconnected gear.
- **Live 3D Ping & Traceroute Console** — Run `ping <host|ip>`, `traceroute <src> <dst>`, `subnet <cidr>`, `arp -a`, `ip route`, and `diag` against the live topology. Simulate hardware outages (power off a switch or router) to watch routes break in real time!
- **3 Pre-Built Topologies + JSON Export/Import** — Explore *Niko's Proxmox Homelab*, *Campus Multi-Subnet Lab*, and *Zero-Trust DMZ Security Lab*, export/import JSON snapshots, and save 3D PNG renders.

## Quick Start

```bash
npm install
npm run dev
```

Run the IPv4 / CIDR / Routing unit test suite:

```bash
npm test
```

Build for production:

```bash
npm run build
```

## Architecture

- `src/utils/networkMath.js` — Bitwise IPv4/CIDR parser, subnet membership checker, BFS shortest-path router over active links, and conflict diagnostics.
- `src/three/hardwareModels.js` — Procedural 3D network & server hardware builders + high-DPI CanvasTexture HUD sprites.
- `src/components/TopologyViewport3D.jsx` — Three.js WebGLRenderer, RoomEnvironment PMREM lighting, OrbitControls camera presets, raycast picking, ground-plane dragging, curved `TubeGeometry` cables, and animated packet flows.
- `src/components/InspectorPanel.jsx` — Tabbed Device Editor, VLAN/CIDR Calculator, and Health Diagnostics panel.
- `src/components/NocConsole.jsx` — Interactive NOC terminal wired to live topology routing.
- `tests/networkMath.test.js` — Node built-in test runner unit tests.
