// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Dimensions, View} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {
    runOnJS,
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated';
import Svg, {Circle, Line, Text as SvgText, G} from 'react-native-svg';

import {debugLog} from '@store/debug_log';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';

import type {GraphEntity, GraphRelation} from './smart_notebook_api';

// ---- Types ----

type NodePosition = {
    x: number;
    y: number;
};

type SimNode = {
    uuid: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
};

type KnowledgeGraphProps = {
    entities: GraphEntity[];
    relations: GraphRelation[];
    selectedUuid: string | null;
    /** 单击节点 → 选中显示详情面板（不换图，对齐 webapp 单击语义） */
    onSelectEntity: (uuid: string | null) => void;
    /** 双击节点 → 整图替换为该实体的一跳邻居（对齐 webapp 双击跳转） */
    onEntityActivate: (uuid: string) => void;
    theme: Theme;

    /** ScrollView 场景需显式给高；缺省 flex:1 填满父容器（onLayout 实测尺寸布局） */
    height?: number;
}

// ---- Force-directed layout ----
// 三档半径（中心 44 / 邻居 30 / 其余 24）参与斥力与碰撞分离，
// 保证节点互不重叠、不挤成一团；中心引力只作用于非中心节点且更弱。

const NODE_RADIUS_CENTER = 44;
const NODE_RADIUS_RELATED = 30;
const NODE_RADIUS_OTHER = 24;

function computeLayout(
    entities: GraphEntity[],
    relations: GraphRelation[],
    width: number,
    height: number,
    centerUuid: string | null,
): Map<string, NodePosition> {
    if (entities.length === 0) {
        return new Map();
    }

    const n = entities.length;
    const cx = width / 2;
    const cy = height / 2;

    // Build adjacency
    const nameToUuid = new Map<string, string>();
    entities.forEach((e) => nameToUuid.set(e.name, e.uuid));

    const edges: Array<{source: string; target: string}> = [];
    for (const rel of relations) {
        const srcUuid = nameToUuid.get(rel.source) || entities.find((e) => e.uuid === rel.source)?.uuid;
        const tgtUuid = nameToUuid.get(rel.target) || entities.find((e) => e.uuid === rel.target)?.uuid;
        if (srcUuid && tgtUuid && srcUuid !== tgtUuid) {
            edges.push({source: srcUuid, target: tgtUuid});
        }
    }

    const radiusOf = (uuid: string) => (
        uuid === centerUuid ? NODE_RADIUS_CENTER : NODE_RADIUS_OTHER
    );

    // Initialize：中心节点放正中，其余沿大圆环分布（半径按节点数自适应，避免初始就挤）
    const ringRadius = Math.min(width, height) * (n > 24 ? 0.46 : 0.38);
    const nodes: SimNode[] = entities.map((e, i) => {
        const isCenter = e.uuid === centerUuid;
        let x: number;
        let y: number;
        if (isCenter) {
            x = cx;
            y = cy;
        } else {
            const angle = (2 * Math.PI * i) / n - Math.PI / 2;
            x = cx + ringRadius * Math.cos(angle) + (Math.random() - 0.5) * 24;
            y = cy + ringRadius * Math.sin(angle) + (Math.random() - 0.5) * 24;
        }
        return {uuid: e.uuid, x, y, vx: 0, vy: 0, r: radiusOf(e.uuid)};
    });

    const nodeIndexMap = new Map<string, number>();
    nodes.forEach((node, i) => nodeIndexMap.set(node.uuid, i));

    // Force-directed simulation
    const iterations = Math.min(400, 120 + n * 4);
    const repulsionStrength = 9000 + n * 160;
    const attractionStrength = 0.003;
    const centerGravity = 0.004;
    const damping = 0.82;

    for (let iter = 0; iter < iterations; iter++) {
        const temp = 1 - iter / iterations;

        // Pairwise repulsion（距离越近推得越猛，半径参与最小间距）
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const dx = nodes[j].x - nodes[i].x;
                const dy = nodes[j].y - nodes[i].y;
                let dist = Math.sqrt(dx * dx + dy * dy);
                const minDist = nodes[i].r + nodes[j].r + 26;
                if (dist < 1) {
                    dist = 1;
                }

                const force = (repulsionStrength * temp) / (dist * dist);
                const overlap = Math.max(0, minDist - dist);
                const push = overlap * 0.12;
                const fx = (dx / dist) * (force + push);
                const fy = (dy / dist) * (force + push);

                nodes[i].vx -= fx;
                nodes[i].vy -= fy;
                nodes[j].vx += fx;
                nodes[j].vy += fy;
            }
        }

        // Edge attraction
        for (const edge of edges) {
            const si = nodeIndexMap.get(edge.source);
            const ti = nodeIndexMap.get(edge.target);
            if (si === undefined || ti === undefined) {
                continue;
            }

            const dx = nodes[ti].x - nodes[si].x;
            const dy = nodes[ti].y - nodes[si].y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 1) {
                continue;
            }

            const force = dist * attractionStrength * temp;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;

            nodes[si].vx += fx;
            nodes[si].vy += fy;
            nodes[ti].vx -= fx;
            nodes[ti].vy -= fy;
        }

        // Center gravity（只拉非中心节点；中心节点钉在正中）
        for (const node of nodes) {
            if (node.uuid === centerUuid) {
                node.vx = 0;
                node.vy = 0;
                node.x = cx;
                node.y = cy;
                continue;
            }
            node.vx += (cx - node.x) * centerGravity * temp;
            node.vy += (cy - node.y) * centerGravity * temp;
        }

        // Integrate with damping + boundary
        for (const node of nodes) {
            node.vx *= damping;
            node.vy *= damping;
            node.x += node.vx;
            node.y += node.vy;

            node.x = Math.max(node.r + 8, Math.min(width - node.r - 8, node.x));
            node.y = Math.max(node.r + 8, Math.min(height - node.r - 8, node.y));
        }
    }

    // 碰撞分离收尾：多轮硬推开残余重叠（min 间距 = 两半径和 + 18）
    for (let pass = 0; pass < 40; pass++) {
        let moved = false;
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                let dx = nodes[j].x - nodes[i].x;
                let dy = nodes[j].y - nodes[i].y;
                let dist = Math.sqrt(dx * dx + dy * dy);
                const minDist = nodes[i].r + nodes[j].r + 18;
                if (dist >= minDist) {
                    continue;
                }
                if (dist < 1) {
                    dx = Math.random() - 0.5;
                    dy = Math.random() - 0.5;
                    dist = 1;
                }
                const overlap = (minDist - dist) / 2;
                const ux = dx / dist;
                const uy = dy / dist;

                // 中心节点不动（钉在中心），只推对方
                const iFixed = nodes[i].uuid === centerUuid;
                const jFixed = nodes[j].uuid === centerUuid;
                if (!iFixed) {
                    nodes[i].x -= ux * overlap * (jFixed ? 2 : 1);
                    nodes[i].y -= uy * overlap * (jFixed ? 2 : 1);
                }
                if (!jFixed) {
                    nodes[j].x += ux * overlap * (iFixed ? 2 : 1);
                    nodes[j].y += uy * overlap * (iFixed ? 2 : 1);
                }
                moved = true;
            }
        }
        if (!moved) {
            break;
        }

        // 边界再夹一次
        for (const node of nodes) {
            node.x = Math.max(node.r + 8, Math.min(width - node.r - 8, node.x));
            node.y = Math.max(node.r + 8, Math.min(height - node.r - 8, node.y));
        }
    }

    const result = new Map<string, NodePosition>();
    nodes.forEach((node) => {
        result.set(node.uuid, {x: node.x, y: node.y});
    });
    return result;
}

// ---- Component ----

const KnowledgeGraph = ({
    entities,
    relations,
    selectedUuid,
    onSelectEntity,
    onEntityActivate,
    theme,
    height,
}: KnowledgeGraphProps) => {
    const style = getStyleSheet(theme);

    // 实测容器尺寸做布局（填满可用空间而非固定 300 高）；onLayout 前用窗口尺寸兜底
    const {width: screenWidth, height: screenHeight} = Dimensions.get('window');
    const [size, setSize] = useState({width: screenWidth - 32, height: height || screenHeight * 0.6});
    const graphWidth = size.width;
    const graphHeight = size.height;
    const onLayout = useCallback((e: {nativeEvent: {layout: {width: number; height: number}}}) => {
        const {width: w, height: h} = e.nativeEvent.layout;
        if (w > 0 && h > 0 && (w !== size.width || h !== size.height)) {
            setSize({width: w, height: h});
        }
    }, [size.width, size.height]);

    // 一跳邻居集合（配色/半径三档）
    const relatedUuids = useMemo(() => {
        if (!selectedUuid) {
            return new Set<string>();
        }
        const related = new Set<string>();
        for (const rel of relations) {
            const srcEntity = entities.find((e) => e.uuid === rel.source || e.name === rel.source);
            const tgtEntity = entities.find((e) => e.uuid === rel.target || e.name === rel.target);
            if (srcEntity?.uuid === selectedUuid && tgtEntity && tgtEntity.uuid !== selectedUuid) {
                related.add(tgtEntity.uuid);
            }
            if (tgtEntity?.uuid === selectedUuid && srcEntity && srcEntity.uuid !== selectedUuid) {
                related.add(srcEntity.uuid);
            }
        }
        return related;
    }, [selectedUuid, relations, entities]);

    // 节点位置（可拖拽的 mutable 状态；数据/尺寸变化时重算布局）
    const [positions, setPositions] = useState<Map<string, NodePosition>>(() => new Map());
    useEffect(() => {
        setPositions(computeLayout(entities, relations, graphWidth, graphHeight, selectedUuid));
    }, [entities, relations, graphWidth, graphHeight, selectedUuid]);
    const positionsRef = useRef(positions);
    positionsRef.current = positions;

    // Pan / zoom state（全部 shared value——worklet 不能捕获普通 ref，
    // 否则 UI 线程访问 .current 直接崩溃；对齐 channel.tsx 手势成熟写法）
    const translateX = useSharedValue(0);
    const translateY = useSharedValue(0);
    const scale = useSharedValue(1);
    const savedTranslateX = useSharedValue(0);
    const savedTranslateY = useSharedValue(0);
    const savedScale = useSharedValue(1);

    // 节点拖拽（dragMode=shared；uuid/起点只在 JS 回调里用 ref）
    const dragMode = useSharedValue(false);
    const dragUuidRef = useRef<string | null>(null);
    const dragStartRef = useRef<NodePosition>({x: 0, y: 0});

    // 轻点不走 SVG onPress（其老 TouchableMixin 与 RNGH 共存会崩，718 实测单击
    // SIGABRT），统一走 RNGH 触摸回调：down 记录命中节点，up 时位移小即轻点
    const downInfoRef = useRef<{x: number; y: number; uuid: string | null; multi: boolean} | null>(null);
    const lastTapRef = useRef<{uuid: string; time: number} | null>(null);

    // 命中检测：屏幕坐标 → 图坐标（screen = center + (g-center)*scale + translate）
    const hitTest = useCallback((sx: number, sy: number): {uuid: string; pos: NodePosition} | null => {
        const gX = (sx - translateX.value - graphWidth / 2) / scale.value + graphWidth / 2;
        const gY = (sy - translateY.value - graphHeight / 2) / scale.value + graphHeight / 2;
        let best: {uuid: string; pos: NodePosition; dist: number} | null = null;
        for (const entity of entities) {
            const pos = positionsRef.current.get(entity.uuid);
            if (!pos) {
                continue;
            }
            const isCenter = entity.uuid === selectedUuid;
            const isRelated = relatedUuids.has(entity.uuid);
            let r = NODE_RADIUS_OTHER;
            if (isCenter) {
                r = NODE_RADIUS_CENTER;
            } else if (isRelated) {
                r = NODE_RADIUS_RELATED;
            }
            const dist = Math.sqrt((gX - pos.x) ** 2 + (gY - pos.y) ** 2);
            if (dist <= r + 12 && (!best || dist < best.dist)) {
                best = {uuid: entity.uuid, pos, dist};
            }
        }
        return best ? {uuid: best.uuid, pos: best.pos} : null;
    }, [entities, selectedUuid, relatedUuids, graphWidth, graphHeight, translateX, translateY, scale]);

    // 拖节点：位移按当前缩放换算回图坐标
    const setNodePos = useCallback((dx: number, dy: number) => {
        const uuid = dragUuidRef.current;
        if (!uuid) {
            return;
        }
        const s = scale.value || 1;
        const start = dragStartRef.current;
        const nx = start.x + dx / s;
        const ny = start.y + dy / s;
        setPositions((prev) => {
            const next = new Map(prev);
            next.set(uuid, {x: nx, y: ny});
            return next;
        });
    }, [scale]);

    // 触摸落下（JS）：记录基准平移 + 命中检测决定拖节点还是拖全图
    const onPanStart = useCallback((sx: number, sy: number) => {
        savedTranslateX.value = translateX.value;
        savedTranslateY.value = translateY.value;
        const hit = hitTest(sx, sy);
        if (hit) {
            dragUuidRef.current = hit.uuid;
            dragStartRef.current = hit.pos;
            dragMode.value = true;
        } else {
            dragUuidRef.current = null;
            dragMode.value = false;
        }
        downInfoRef.current = {x: sx, y: sy, uuid: hit?.uuid ?? null, multi: downInfoRef.current?.multi ?? false};
        debugLog('[kgraph] touch down', sx, sy, 'hit=', hit?.uuid ?? 'none');
    }, [hitTest, translateX, translateY, savedTranslateX, savedTranslateY]);

    // 第二根手指落下（捏合）：本次触摸不判轻点
    const onMultiTouch = useCallback(() => {
        if (downInfoRef.current) {
            downInfoRef.current.multi = true;
        }
    }, []);

    // 手势结束（JS）：拖拽收尾
    const onPanEnd = useCallback(() => {
        dragUuidRef.current = null;
        dragMode.value = false;
    }, []);

    // 手指抬起（JS）：位移小于阈值=轻点；300ms 内同节点两次轻点=双击，否则单击
    // （skip/drag 不打日志——touch down 之后没有 tap 日志即说明未判为轻点）
    const onTouchUp = useCallback((x: number, y: number) => {
        const down = downInfoRef.current;
        downInfoRef.current = null;
        if (!down || down.multi || !down.uuid) {
            return;
        }
        if (Math.abs(x - down.x) >= 10 || Math.abs(y - down.y) >= 10) {
            return;
        }
        const now = Date.now();
        const last = lastTapRef.current;
        if (last && last.uuid === down.uuid && now - last.time <= 300) {
            debugLog('[kgraph] tap double → activate', down.uuid);
            lastTapRef.current = null;
            onEntityActivate(down.uuid);
            return;
        }
        debugLog('[kgraph] tap single → select', down.uuid);
        lastTapRef.current = {uuid: down.uuid, time: now};
        onSelectEntity(down.uuid);
    }, [onSelectEntity, onEntityActivate]);

    const setNodePosJS = runOnJS(setNodePos);
    const onPanStartJS = runOnJS(onPanStart);
    const onMultiTouchJS = runOnJS(onMultiTouch);
    const onPanEndJS = runOnJS(onPanEnd);
    const onTouchUpJS = runOnJS(onTouchUp);

    const gesture = useMemo(() => {
        return Gesture.Simultaneous(
            // Pan：触摸落下即命中检测（拖节点/拖全图，对齐 webapp 鼠标拖放）；
            // 手指抬起位移小=轻点（不走 SVG onPress，见 downInfoRef 注释）
            Gesture.Pan()
                .onTouchesDown((e) => {
                    'worklet';
                    if (e.numberOfTouches > 0) {
                        onPanStartJS(e.allTouches[0].x, e.allTouches[0].y);
                        if (e.numberOfTouches > 1) {
                            onMultiTouchJS();
                        }
                    }
                })
                .onTouchesUp((e) => {
                    'worklet';
                    if (e.changedTouches.length > 0) {
                        onTouchUpJS(e.changedTouches[0].x, e.changedTouches[0].y);
                    }
                })
                .onUpdate((e) => {
                    'worklet';
                    if (dragMode.value) {
                        setNodePosJS(e.translationX, e.translationY);
                    } else {
                        translateX.value = savedTranslateX.value + e.translationX;
                        translateY.value = savedTranslateY.value + e.translationY;
                    }
                })
                .onEnd(() => {
                    'worklet';
                    if (dragMode.value) {
                        onPanEndJS();
                    }
                }),
            // Pinch zoom
            Gesture.Pinch()
                .onStart(() => {
                    'worklet';
                    savedScale.value = scale.value;
                })
                .onUpdate((e) => {
                    'worklet';
                    scale.value = Math.max(0.5, Math.min(3, savedScale.value * e.scale));
                }),
        );
    }, [translateX, translateY, scale, savedTranslateX, savedTranslateY, savedScale, onPanStartJS, onMultiTouchJS, onTouchUpJS, setNodePosJS, onPanEndJS]);

    const animatedStyle = useAnimatedStyle(() => ({
        transform: [
            {translateX: translateX.value},
            {translateY: translateY.value},
            {scale: scale.value},
        ],
    }));

    if (entities.length === 0) {
        return (
            <View style={style.emptyContainer}>
                <SvgText
                    fill={changeOpacity(theme.centerChannelColor, 0.5)}
                    fontSize={14}
                    textAnchor='middle'
                >
                    暂无图谱数据
                </SvgText>
            </View>
        );
    }

    // 节点三档（中心/邻居/其余）：尺寸+颜色+透明度都区分，中心带光圈不会认错
    const getNodeRadius = (uuid: string): number => {
        if (uuid === selectedUuid) {
            return NODE_RADIUS_CENTER;
        }
        if (relatedUuids.has(uuid)) {
            return NODE_RADIUS_RELATED;
        }
        return NODE_RADIUS_OTHER;
    };

    const getNodeColor = (uuid: string): string => {
        if (uuid === selectedUuid) {
            return theme.onlineIndicator;
        }
        if (relatedUuids.has(uuid)) {
            return theme.buttonBg;
        }
        return changeOpacity(theme.centerChannelColor, 0.25);
    };

    const getNodeTextColor = (uuid: string): string => {
        if (uuid === selectedUuid || relatedUuids.has(uuid)) {
            return theme.centerChannelBg;
        }
        return theme.centerChannelColor;
    };

    const getNodeFontSize = (uuid: string): number => {
        if (uuid === selectedUuid) {
            return 13;
        }
        return relatedUuids.has(uuid) ? 11 : 10;
    };

    return (
        <View
            style={[style.container, height ? {height} : style.containerFill]}
            onLayout={onLayout}
        >
            <GestureDetector gesture={gesture}>
                <Animated.View style={[style.graphContainer, animatedStyle]}>
                    <Svg
                        width={graphWidth}
                        height={graphHeight}
                    >
                        {/* Edges */}
                        {relations.map((rel, idx) => {
                            const srcEntity = entities.find((e) => e.uuid === rel.source || e.name === rel.source);
                            const tgtEntity = entities.find((e) => e.uuid === rel.target || e.name === rel.target);
                            if (!srcEntity || !tgtEntity) {
                                return null;
                            }

                            const srcPos = positions.get(srcEntity.uuid);
                            const tgtPos = positions.get(tgtEntity.uuid);
                            if (!srcPos || !tgtPos) {
                                return null;
                            }

                            const midX = (srcPos.x + tgtPos.x) / 2;
                            const midY = (srcPos.y + tgtPos.y) / 2;

                            return (
                                <G key={`edge-${idx}`}>
                                    <Line
                                        x1={srcPos.x}
                                        y1={srcPos.y}
                                        x2={tgtPos.x}
                                        y2={tgtPos.y}
                                        stroke={changeOpacity(theme.centerChannelColor, 0.35)}
                                        strokeWidth={2}
                                    />
                                    {rel.relation_type && (
                                        <SvgText
                                            x={midX}
                                            y={midY - 5}
                                            fill={changeOpacity(theme.centerChannelColor, 0.5)}
                                            fontSize={12}
                                            textAnchor='middle'
                                        >
                                            {rel.relation_type}
                                        </SvgText>
                                    )}
                                </G>
                            );
                        })}

                        {/* Nodes（无触摸处理器：轻点/双击/拖拽全走 RNGH 手势，
                            避免react-native-svg老 TouchableMixin 与 RNGH 共存崩溃） */}
                        {entities.map((entity) => {
                            const pos = positions.get(entity.uuid);
                            if (!pos) {
                                return null;
                            }

                            const radius = getNodeRadius(entity.uuid);
                            const color = getNodeColor(entity.uuid);
                            const textColor = getNodeTextColor(entity.uuid);
                            const isCenter = entity.uuid === selectedUuid;
                            const displayName = entity.name.length > 8? entity.name.substring(0, 7) + '…': entity.name;

                            return (
                                <G key={entity.uuid}>
                                    {isCenter && (

                                        // 中心光圈（与其它节点拉开识别度）
                                        <Circle
                                            cx={pos.x}
                                            cy={pos.y}
                                            r={radius + 9}
                                            fill='transparent'
                                            stroke={changeOpacity(theme.onlineIndicator, 0.45)}
                                            strokeWidth={2}
                                        />
                                    )}
                                    <Circle
                                        cx={pos.x}
                                        cy={pos.y}
                                        r={radius}
                                        fill={color}
                                        stroke={isCenter ? theme.onlineIndicator : changeOpacity(theme.centerChannelColor, 0.35)}
                                        strokeWidth={isCenter ? 4 : 1.5}
                                    />
                                    <SvgText
                                        x={pos.x}
                                        y={pos.y + 5}
                                        fill={textColor}
                                        fontSize={getNodeFontSize(entity.uuid)}
                                        fontWeight={isCenter ? 'bold' : 'normal'}
                                        textAnchor='middle'
                                    >
                                        {displayName}
                                    </SvgText>
                                </G>
                            );
                        })}
                    </Svg>
                </Animated.View>
            </GestureDetector>
        </View>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        marginHorizontal: 16,
        marginBottom: 16,
        borderRadius: 12,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.03),
        overflow: 'hidden',
    },
    containerFill: {
        flex: 1,
    },
    graphContainer: {
        flex: 1,
    },
    emptyContainer: {
        height: 100,
        alignItems: 'center',
        justifyContent: 'center',
    },
}));

export default KnowledgeGraph;
