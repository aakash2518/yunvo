import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';

const NODE_RADIUS = 22;
const NODE_COLORS = {
    host: { fill: 'rgba(0,212,255,0.15)', stroke: '#00d4ff', glow: 'rgba(0,212,255,0.4)' },
    user: { fill: 'rgba(0,230,118,0.15)', stroke: '#00e676', glow: 'rgba(0,230,118,0.4)' },
    hash: { fill: 'rgba(255,171,64,0.15)', stroke: '#ffab40', glow: 'rgba(255,171,64,0.4)' },
    network_indicator: { fill: 'rgba(224,64,251,0.15)', stroke: '#e040fb', glow: 'rgba(224,64,251,0.4)' },
};

const SEVERITY_COLORS = {
    critical: '#ff1744',
    high: '#ff6d00',
    medium: '#ffab40',
    low: '#69f0ae',
    info: '#40c4ff',
    unknown: '#78909c',
};

// SVG path data for node icons (no emojis)
const NODE_ICONS = {
    host: 'M4 6h16v10H4zM8 16v4M16 16v4M2 20h20',
    user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 3a4 4 0 110 8 4 4 0 010-8',
    hash: 'M4 9h16M4 15h16M10 3L8 21M16 3L14 21',
    network_indicator: 'M12 2a10 10 0 100 20 10 10 0 000-20zM2 12h20M12 2a15 15 0 014 10 15 15 0 01-4 10M12 2a15 15 0 00-4 10 15 15 0 004 10',
};

export default function GraphCanvas({
    nodes,
    edges,
    allNodes,
    selectedNodeId,
    setSelectedNodeId,
    hypothesisLinkedIds,
}) {
    const svgRef = useRef(null);
    const containerRef = useRef(null);
    const simulationRef = useRef(null);
    const zoomRef = useRef(null);
    const [tooltip, setTooltip] = useState(null);
    const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
    const [focusedNodeId, setFocusedNodeId] = useState(null);
    const [focusHistory, setFocusHistory] = useState([]);

    // Track dimensions
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const ro = new ResizeObserver((entries) => {
            const { width, height } = entries[0].contentRect;
            setDimensions({ width, height });
        });
        ro.observe(container);
        return () => ro.disconnect();
    }, []);

    // Compute focused view: show only focused node + its direct neighbors
    const focusedData = (() => {
        if (!focusedNodeId) return { nodes, edges };

        const connectedEdges = edges.filter(
            e => e.source_id === focusedNodeId || e.target_id === focusedNodeId
        );
        const connectedIds = new Set([focusedNodeId]);
        connectedEdges.forEach(e => {
            connectedIds.add(e.source_id);
            connectedIds.add(e.target_id);
        });
        const connectedNodes = nodes.filter(n => connectedIds.has(n.id));

        return { nodes: connectedNodes, edges: connectedEdges };
    })();

    const displayNodes = focusedData.nodes;
    const displayEdges = focusedData.edges;

    // Focus on a node (double-click)
    const focusOnNode = (nodeId) => {
        setFocusHistory(prev => [...prev, focusedNodeId]);
        setFocusedNodeId(nodeId);
        setSelectedNodeId(nodeId);
    };

    // Go back one level
    const goBack = () => {
        if (focusHistory.length > 0) {
            const prev = focusHistory[focusHistory.length - 1];
            setFocusHistory(h => h.slice(0, -1));
            setFocusedNodeId(prev);
        } else {
            setFocusedNodeId(null);
        }
    };

    // Clear focus
    const clearFocus = () => {
        setFocusedNodeId(null);
        setFocusHistory([]);
    };

    // D3 force simulation
    useEffect(() => {
        if (!svgRef.current || displayNodes.length === 0) return;

        const svg = d3.select(svgRef.current);
        const { width, height } = dimensions;

        // Clear previous
        svg.selectAll('*').remove();

        // Defs for arrow markers and glows
        const defs = svg.append('defs');

        // Arrow marker
        defs.append('marker')
            .attr('id', 'arrowhead')
            .attr('viewBox', '0 -5 10 10')
            .attr('refX', NODE_RADIUS + 12)
            .attr('refY', 0)
            .attr('markerWidth', 8)
            .attr('markerHeight', 8)
            .attr('orient', 'auto')
            .append('path')
            .attr('d', 'M0,-4L8,0L0,4')
            .attr('fill', 'rgba(100,160,255,0.3)');

        // Focused arrow (brighter)
        defs.append('marker')
            .attr('id', 'arrowhead-focused')
            .attr('viewBox', '0 -5 10 10')
            .attr('refX', NODE_RADIUS + 12)
            .attr('refY', 0)
            .attr('markerWidth', 10)
            .attr('markerHeight', 10)
            .attr('orient', 'auto')
            .append('path')
            .attr('d', 'M0,-4L8,0L0,4')
            .attr('fill', 'rgba(100,200,255,0.6)');

        // Glow filters for each type
        Object.entries(NODE_COLORS).forEach(([type, colors]) => {
            const filter = defs.append('filter')
                .attr('id', `glow-${type}`)
                .attr('x', '-50%').attr('y', '-50%')
                .attr('width', '200%').attr('height', '200%');
            filter.append('feGaussianBlur')
                .attr('stdDeviation', '4')
                .attr('result', 'coloredBlur');
            const merge = filter.append('feMerge');
            merge.append('feMergeNode').attr('in', 'coloredBlur');
            merge.append('feMergeNode').attr('in', 'SourceGraphic');
        });

        // Build graph data
        const nodeRadius = focusedNodeId ? NODE_RADIUS + 4 : NODE_RADIUS;
        const graphNodes = displayNodes.map((n) => ({
            ...n,
            id: n.id,
        }));

        const nodeIds = new Set(graphNodes.map((n) => n.id));

        const graphEdges = displayEdges
            .filter((e) => nodeIds.has(e.source_id) && nodeIds.has(e.target_id))
            .map((e) => ({
                ...e,
                source: e.source_id,
                target: e.target_id,
            }));

        // Zoom behavior
        const zoomGroup = svg.append('g');

        const zoom = d3.zoom()
            .scaleExtent([0.2, 4])
            .on('zoom', (event) => {
                zoomGroup.attr('transform', event.transform);
            });

        svg.call(zoom);
        zoomRef.current = zoom;

        // Grid pattern
        const gridSize = 40;
        const gridGroup = zoomGroup.append('g').attr('class', 'grid');
        for (let x = -2000; x < 4000; x += gridSize) {
            gridGroup.append('line')
                .attr('x1', x).attr('y1', -2000)
                .attr('x2', x).attr('y2', 4000)
                .attr('class', 'graph-grid-line');
        }
        for (let y = -2000; y < 4000; y += gridSize) {
            gridGroup.append('line')
                .attr('x1', -2000).attr('y1', y)
                .attr('x2', 4000).attr('y2', y)
                .attr('class', 'graph-grid-line');
        }

        // Edges
        const edgeGroup = zoomGroup.append('g');
        const edgeLines = edgeGroup.selectAll('line')
            .data(graphEdges)
            .enter()
            .append('line')
            .attr('class', (d) => {
                const isLinked = hypothesisLinkedIds.includes(d.source_id) && hypothesisLinkedIds.includes(d.target_id);
                return `edge-line ${isLinked ? 'highlighted' : ''} ${focusedNodeId ? 'focused-mode' : ''}`;
            })
            .attr('marker-end', focusedNodeId ? 'url(#arrowhead-focused)' : 'url(#arrowhead)')
            .attr('stroke-width', focusedNodeId ? 2 : 1);

        // Edge labels
        const edgeLabels = edgeGroup.selectAll('text')
            .data(graphEdges)
            .enter()
            .append('text')
            .attr('class', (d) => {
                const isLinked = hypothesisLinkedIds.includes(d.source_id) && hypothesisLinkedIds.includes(d.target_id);
                return `edge-label ${isLinked ? 'highlighted' : ''}`;
            })
            .text((d) => d.relationship)
            .attr('font-size', focusedNodeId ? '11px' : '9px')
            .attr('fill-opacity', focusedNodeId ? 0.8 : 0.5);

        // Node groups
        const nodeGroup = zoomGroup.append('g');
        const nodeGs = nodeGroup.selectAll('g')
            .data(graphNodes, (d) => d.id)
            .enter()
            .append('g')
            .attr('class', 'node-group')
            .call(d3.drag()
                .on('start', (event, d) => {
                    if (!event.active) simulation.alphaTarget(0.3).restart();
                    d.fx = d.x;
                    d.fy = d.y;
                })
                .on('drag', (event, d) => {
                    d.fx = event.x;
                    d.fy = event.y;
                })
                .on('end', (event, d) => {
                    if (!event.active) simulation.alphaTarget(0);
                    d.fx = null;
                    d.fy = null;
                })
            );

        // Determine node sizing — focused node is bigger
        const getRadius = (d) => {
            if (focusedNodeId && d.id === focusedNodeId) return NODE_RADIUS + 8;
            if (focusedNodeId) return NODE_RADIUS + 2;
            return NODE_RADIUS;
        };

        // Severity ring
        nodeGs.append('circle')
            .attr('r', (d) => getRadius(d) + 4)
            .attr('class', 'node-severity')
            .attr('stroke', (d) => SEVERITY_COLORS[d.severity] || SEVERITY_COLORS.unknown)
            .attr('stroke-dasharray', '3 2');

        // Main circle
        nodeGs.append('circle')
            .attr('r', getRadius)
            .attr('class', (d) => {
                let cls = `node-circle ${d.node_type}`;
                if (d.id === selectedNodeId) cls += ' selected';
                if (d.id === focusedNodeId) cls += ' focused-center';
                if (hypothesisLinkedIds.includes(d.id)) cls += ' hypothesis-linked';
                return cls;
            })
            .attr('fill', (d) => NODE_COLORS[d.node_type]?.fill || '#333')
            .attr('stroke', (d) => NODE_COLORS[d.node_type]?.stroke || '#666')
            .attr('stroke-width', (d) => focusedNodeId && d.id === focusedNodeId ? 2.5 : 1.5)
            .attr('filter', (d) => {
                if (d.id === selectedNodeId || d.id === focusedNodeId || hypothesisLinkedIds.includes(d.id)) {
                    return `url(#glow-${d.node_type})`;
                }
                return null;
            });

        // Icon path
        nodeGs.append('path')
            .attr('d', (d) => NODE_ICONS[d.node_type] || '')
            .attr('class', (d) => `node-icon ${d.node_type}`)
            .attr('transform', (d) => {
                const r = getRadius(d);
                const scale = r / NODE_RADIUS;
                return `translate(${-12 * scale},${-12 * scale}) scale(${scale})`;
            });

        // Label — show full label in focus mode
        nodeGs.append('text')
            .attr('class', 'node-label')
            .attr('y', (d) => getRadius(d) + 16)
            .attr('font-size', focusedNodeId ? '12px' : '10px')
            .text((d) => {
                if (focusedNodeId) return d.label.length > 30 ? d.label.slice(0, 28) + '..' : d.label;
                return d.label.length > 18 ? d.label.slice(0, 16) + '..' : d.label;
            });

        // Connection count badge in focus mode
        if (focusedNodeId) {
            nodeGs.filter(d => d.id !== focusedNodeId).append('text')
                .attr('class', 'node-connection-badge')
                .attr('y', (d) => -(getRadius(d) + 8))
                .attr('text-anchor', 'middle')
                .attr('font-size', '9px')
                .attr('fill', '#78909c')
                .text((d) => {
                    const props = d.properties || {};
                    if (props.port) return `:${props.port}`;
                    if (props.service) return props.service;
                    return '';
                });
        }

        // Single click — select
        nodeGs.on('click', (event, d) => {
            event.stopPropagation();
            setSelectedNodeId(d.id === selectedNodeId ? null : d.id);
        });

        // Double click — focus into this node
        nodeGs.on('dblclick', (event, d) => {
            event.stopPropagation();
            event.preventDefault();
            focusOnNode(d.id);
        });

        // Hover tooltip
        nodeGs.on('mouseenter', (event, d) => {
            const rect = containerRef.current.getBoundingClientRect();
            const connCount = edges.filter(e => e.source_id === d.id || e.target_id === d.id).length;
            setTooltip({
                x: event.clientX - rect.left + 12,
                y: event.clientY - rect.top - 10,
                type: d.node_type,
                label: d.label,
                severity: d.severity,
                connections: connCount,
                hint: focusedNodeId ? null : 'Double-click to focus',
            });
        });

        nodeGs.on('mouseleave', () => {
            setTooltip(null);
        });

        // Click on blank area deselects (but doesn't clear focus)
        svg.on('click', () => {
            setSelectedNodeId(null);
        });

        // Force simulation — spread more in focus mode
        const linkDistance = focusedNodeId ? 200 : 150;
        const chargeStrength = focusedNodeId ? -600 : -400;

        const simulation = d3.forceSimulation(graphNodes)
            .force('link', d3.forceLink(graphEdges).id((d) => d.id).distance(linkDistance))
            .force('charge', d3.forceManyBody().strength(chargeStrength))
            .force('center', d3.forceCenter(width / 2, height / 2))
            .force('collision', d3.forceCollide().radius((d) => getRadius(d) + 25))
            .on('tick', () => {
                edgeLines
                    .attr('x1', (d) => d.source.x)
                    .attr('y1', (d) => d.source.y)
                    .attr('x2', (d) => d.target.x)
                    .attr('y2', (d) => d.target.y);

                edgeLabels
                    .attr('x', (d) => (d.source.x + d.target.x) / 2)
                    .attr('y', (d) => (d.source.y + d.target.y) / 2 - 6);

                nodeGs.attr('transform', (d) => `translate(${d.x},${d.y})`);
            });

        simulationRef.current = simulation;

        return () => {
            simulation.stop();
        };
    }, [displayNodes, displayEdges, dimensions, selectedNodeId, hypothesisLinkedIds, focusedNodeId]);

    const handleZoomIn = () => {
        const svg = d3.select(svgRef.current);
        svg.transition().duration(300).call(zoomRef.current.scaleBy, 1.3);
    };

    const handleZoomOut = () => {
        const svg = d3.select(svgRef.current);
        svg.transition().duration(300).call(zoomRef.current.scaleBy, 0.7);
    };

    const handleResetZoom = () => {
        const svg = d3.select(svgRef.current);
        svg.transition().duration(500).call(zoomRef.current.transform, d3.zoomIdentity);
    };

    // Get focused node label for breadcrumb
    const focusedNode = focusedNodeId ? nodes.find(n => n.id === focusedNodeId) : null;

    return (
        <div className="graph-container" ref={containerRef}>
            <svg ref={svgRef}></svg>

            {/* Focus breadcrumb bar */}
            {focusedNodeId && (
                <div className="graph-focus-bar">
                    <button className="focus-back-btn" onClick={goBack} title="Go back">
                        <svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
                    </button>
                    <div className="focus-breadcrumb">
                        <span className="focus-label" onClick={clearFocus} style={{ cursor: 'pointer', opacity: 0.6 }}>All Nodes</span>
                        <span className="focus-separator">›</span>
                        <span className="focus-label active" style={{ color: NODE_COLORS[focusedNode?.node_type]?.stroke }}>
                            {focusedNode?.label || '...'}
                        </span>
                        <span className="focus-count">{displayNodes.length} nodes, {displayEdges.length} edges</span>
                    </div>
                    <button className="focus-clear-btn" onClick={clearFocus} title="Show all nodes">
                        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                        Show All
                    </button>
                </div>
            )}

            {/* Tooltip */}
            {tooltip && (
                <div className="tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
                    <div className="tooltip-type" style={{ color: NODE_COLORS[tooltip.type]?.stroke }}>
                        {tooltip.type.replace('_', ' ')}
                    </div>
                    <div className="tooltip-label">{tooltip.label}</div>
                    <div style={{ fontSize: '10px', color: SEVERITY_COLORS[tooltip.severity], marginTop: 4 }}>
                        Severity: {tooltip.severity}
                    </div>
                    <div style={{ fontSize: '10px', color: '#78909c', marginTop: 2 }}>
                        {tooltip.connections} connection{tooltip.connections !== 1 ? 's' : ''}
                    </div>
                    {tooltip.hint && (
                        <div style={{ fontSize: '9px', color: '#546e7a', marginTop: 4, fontStyle: 'italic' }}>
                            {tooltip.hint}
                        </div>
                    )}
                </div>
            )}

            {/* Graph Legend */}
            <div className="graph-legend">
                <div className="legend-item"><div className="legend-dot host"></div>Host</div>
                <div className="legend-item"><div className="legend-dot user"></div>User</div>
                <div className="legend-item"><div className="legend-dot hash"></div>Hash</div>
                <div className="legend-item"><div className="legend-dot indicator"></div>Indicator</div>
            </div>

            {/* Graph Controls */}
            <div className="graph-controls">
                {focusedNodeId && (
                    <button className="graph-control-btn back-btn" onClick={goBack} title="Go Back">
                        <svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
                    </button>
                )}
                <button className="graph-control-btn" onClick={handleZoomIn} title="Zoom In">
                    <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                </button>
                <button className="graph-control-btn" onClick={handleZoomOut} title="Zoom Out">
                    <svg viewBox="0 0 24 24"><path d="M5 12h14" /></svg>
                </button>
                <button className="graph-control-btn" onClick={handleResetZoom} title="Reset View">
                    <svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 109-9M3 3v6h6" /></svg>
                </button>
                {focusedNodeId && (
                    <button className="graph-control-btn show-all-btn" onClick={clearFocus} title="Show All Nodes">
                        <svg viewBox="0 0 24 24"><path d="M2 3h6v6H2zM16 3h6v6h-6zM9 14h6v6H9zM2 17h3M19 17h3M12 8v3" /></svg>
                    </button>
                )}
            </div>
        </div>
    );
}
