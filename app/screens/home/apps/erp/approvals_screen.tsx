// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 审批清单（对齐 webapp 2026-12-29 按具体审批人 mm_approval_flow 审批链版）：
// - 「待我处理」组：my_turn 且未操作——红左竖条+「待你审批」红标签+红边框
// - 「流程中」组：我在链里但还没轮到我——可看进度不可操作
// - 卡片：审批链步骤条（每步具体审批人；已完成✓绿/当前红高亮/未来灰）+ 历史
//   记录折叠区（含驳回理由红字）
// - 批准：直接执行（插件校验当前步骤审批人）；驳回：弹理由输入（必填，
//   500字上限）——理由随审批记录落库并通知提单人
// - 动作走 frappe-sync 插件 /api/approval/action（不用 MCP approval_action），
//   服务端 error 为中文提示直接展示

import {useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    Modal,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    fetchApprovals,
    postApprovalAction,
    type Approval,
} from '../api';

// ---- Document Type Labels ----

const getDoctypeLabels = (intl: ReturnType<typeof useIntl>) => ({
    'Sales Order': intl.formatMessage({id: 'workbench.approval.sales_order', defaultMessage: '销售订单'}),
    'Sales Invoice': intl.formatMessage({id: 'workbench.approval.sales_invoice', defaultMessage: '销售发票'}),
    'Purchase Order': intl.formatMessage({id: 'workbench.approval.purchase_order', defaultMessage: '采购订单'}),
    'Purchase Invoice': intl.formatMessage({id: 'workbench.approval.purchase_invoice', defaultMessage: '采购发票'}),
});

/** 金额千分位（Hermes 无 Intl 保证，手动拼） */
const formatAmount = (n: number) => {
    const abs = Math.abs(n);
    const s = String(abs);
    const parts = [];
    for (let i = s.length; i > 0; i -= 3) {
        parts.unshift(s.slice(Math.max(0, i - 3), i));
    }
    return `${n < 0 ? '-' : ''}¥${parts.join(',')}`;
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    content: {
        padding: 12,
        paddingBottom: 24,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        textAlign: 'center',
        marginTop: 48,
    },
    errorText: {
        ...typography('Body', 100),
        color: theme.errorTextColor,
        textAlign: 'center',
        marginTop: 48,
        paddingHorizontal: 24,
    },

    // ── 分组标题 ──
    groupTitle: {
        ...typography('Body', 100, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        paddingHorizontal: 4,
        paddingVertical: 10,
    },
    groupTitleMyTurn: {
        color: theme.errorTextColor,
    },

    // ── 卡片 ──
    card: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 10,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        overflow: 'hidden',
    },
    cardMyTurn: {
        borderColor: changeOpacity(theme.errorTextColor, 0.55),
    },
    cardMyTurnBar: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 4,
        backgroundColor: theme.errorTextColor,
    },
    cardTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    docType: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        flexShrink: 0,
    },
    docName: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        flex: 1,
        minWidth: 0,
    },
    myTurnTag: {
        backgroundColor: theme.errorTextColor,
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
        flexShrink: 0,
    },
    myTurnTagText: {
        ...typography('Body', 50),
        color: '#FFFFFF',
        fontWeight: '600',
    },
    metaRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
    },
    metaText: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    stateTag: {
        backgroundColor: changeOpacity(theme.buttonBg, 0.12),
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    stateTagText: {
        ...typography('Body', 50, 'SemiBold'),
        color: theme.buttonBg,
    },

    // ── 步骤条 ──
    steps: {
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.08),
        paddingTop: 10,
        gap: 8,
    },
    stepRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    stepDot: {
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    stepDotDone: {
        backgroundColor: changeOpacity('#4CAF50', 0.16),
    },
    stepDotCurrent: {
        backgroundColor: theme.errorTextColor,
    },
    stepDotFuture: {
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    stepDotTextDone: {
        ...typography('Body', 50, 'SemiBold'),
        color: '#4CAF50',
    },
    stepDotTextCurrent: {
        ...typography('Body', 50, 'SemiBold'),
        color: '#FFFFFF',
    },
    stepDotTextFuture: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.5),
    },
    stepInfo: {
        flex: 1,
        minWidth: 0,
    },
    stepState: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
    },
    stepStateCurrent: {
        color: theme.errorTextColor,
    },
    stepStateDone: {
        color: '#4CAF50',
    },
    stepUsers: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },

    // ── 历史折叠区 ──
    historyToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 10,
        paddingVertical: 4,
    },
    historyToggleText: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.56),
    },
    historyEntry: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        gap: 6,
        paddingVertical: 4,
    },
    historyAction: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.8),
    },
    historyTime: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.48),
    },
    historyReason: {
        ...typography('Body', 75),
        color: theme.errorTextColor,
        width: '100%',
    },

    // ── 操作按钮 ──
    actions: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 12,
    },
    approveBtn: {
        flex: 1,
        backgroundColor: theme.buttonBg,
        borderRadius: 6,
        paddingVertical: 10,
        alignItems: 'center',
    },
    rejectBtn: {
        flex: 1,
        backgroundColor: changeOpacity(theme.errorTextColor, 0.12),
        borderRadius: 6,
        paddingVertical: 10,
        alignItems: 'center',
    },
    btnText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    btnTextDanger: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.errorTextColor,
    },
    btnDisabled: {
        opacity: 0.5,
    },

    // ── 驳回理由弹窗 ──
    modalOverlay: {
        flex: 1,
        backgroundColor: changeOpacity('#000000', 0.5),
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalBox: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        padding: 20,
        width: '88%',
    },
    modalTitle: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 8,
    },
    modalHint: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.64),
        marginBottom: 12,
    },
    modalInput: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.2),
        borderRadius: 8,
        padding: 10,
        minHeight: 100,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        textAlignVertical: 'top',
    },
    modalBtnRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 14,
    },
}));

// ---- Component ----

const ApprovalsScreen = () => {
    const theme = useTheme();
    const intl = useIntl();
    const serverUrl = useServerUrl();
    const navigation = useNavigation();

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'workspace.approvals.title', defaultMessage: '审批'})});
    }, [navigation, intl]);

    const [approvals, setApprovals] = useState<Approval[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');
    const [actingKey, setActingKey] = useState('');

    // 驳回弹窗：目标单据 + 理由（必填）
    const [rejectTarget, setRejectTarget] = useState<Approval | null>(null);
    const [rejectReason, setRejectReason] = useState('');

    // 历史折叠区展开状态（key = doctype/name）
    const [expandedHistory, setExpandedHistory] = useState<Set<string>>(new Set());

    const styles = getStyleSheet(theme);
    const DOCTYPE_LABELS = getDoctypeLabels(intl);

    const loadApprovals = useCallback(async () => {
        if (!serverUrl) {
            return;
        }
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            const data = await fetchApprovals(serverUrl, teamId);
            setApprovals(data);
            setError('');
        } catch (e: any) {
            setError(String(e?.message || e));
        }
    }, [serverUrl]);

    useEffect(() => {
        const init = async () => {
            setLoading(true);
            await loadApprovals();
            setLoading(false);
        };
        init();
    }, [loadApprovals]);

    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        await loadApprovals();
        setRefreshing(false);
    }, [loadApprovals]);

    const doAction = useCallback(async (approval: Approval, action: 'Approve' | 'Reject', reason?: string) => {
        const key = `${approval.doctype}/${approval.name}`;
        setActingKey(key);
        let teamId: string | undefined;
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            teamId = await getCurrentTeamId(database);
        } catch {
            // ignore
        }
        const {ok, error: actionError} = await postApprovalAction(serverUrl, approval.doctype, approval.name, action, teamId, reason);
        setActingKey('');
        if (!ok) {
            Alert.alert(
                intl.formatMessage({id: 'approvals.action.failed', defaultMessage: '操作失败'}),
                actionError || intl.formatMessage({id: 'approvals.action.failed.message', defaultMessage: '审批操作未能完成，请重试。'}),
            );
            return;
        }

        // 重新拉取：状态推进后可能仍在链中转入「流程中」，或已到终态消失
        loadApprovals();
    }, [serverUrl, intl, loadApprovals]);

    const performReject = useCallback(() => {
        if (!rejectTarget) {
            return;
        }
        const reason = rejectReason.trim();
        if (!reason) {
            return; // 理由必填——按钮已置灰，此处兜底
        }
        const target = rejectTarget;
        setRejectTarget(null);
        setRejectReason('');
        doAction(target, 'Reject', reason);
    }, [rejectTarget, rejectReason, doAction]);

    const toggleHistory = useCallback((key: string) => {
        setExpandedHistory((prev) => {
            const next = new Set(prev);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    }, []);

    const renderSteps = (approval: Approval) => {
        if (approval.steps.length === 0) {
            return null;
        }
        return (
            <View style={styles.steps}>
                {approval.steps.map((step, idx) => {
                    const isCurrent = idx === approval.step_index;
                    const isDone = idx < approval.step_index;
                    let dotStyle = styles.stepDotFuture;
                    let dotTextStyle = styles.stepDotTextFuture;
                    if (isDone) {
                        dotStyle = styles.stepDotDone;
                        dotTextStyle = styles.stepDotTextDone;
                    } else if (isCurrent) {
                        dotStyle = styles.stepDotCurrent;
                        dotTextStyle = styles.stepDotTextCurrent;
                    }
                    return (
                        <View
                            key={`${step.state}-${idx}`}
                            style={styles.stepRow}
                        >
                            <View style={[styles.stepDot, dotStyle]}>
                                <Text style={dotTextStyle}>{isDone ? '✓' : idx + 1}</Text>
                            </View>
                            <View style={styles.stepInfo}>
                                <Text style={[styles.stepState, isCurrent && styles.stepStateCurrent, isDone && styles.stepStateDone]}>
                                    {step.state}
                                </Text>
                                <Text
                                    style={styles.stepUsers}
                                    numberOfLines={1}
                                >
                                    {step.users.map((u) => u.name).join(' / ')}
                                </Text>
                            </View>
                        </View>
                    );
                })}
            </View>
        );
    };

    const renderHistory = (approval: Approval) => {
        if (approval.history.length === 0) {
            return null;
        }
        const key = `${approval.doctype}/${approval.name}`;
        const expanded = expandedHistory.has(key);
        return (
            <View>
                <TouchableOpacity
                    style={styles.historyToggle}
                    onPress={() => toggleHistory(key)}
                    activeOpacity={0.7}
                    testID={`approvals.history_toggle.${approval.name}`}
                >
                    <CompassIcon
                        name={expanded ? 'chevron-down' : 'chevron-right'}
                        size={16}
                        color={changeOpacity(theme.centerChannelColor, 0.56)}
                    />
                    <Text style={styles.historyToggleText}>
                        {intl.formatMessage({id: 'approvals.history', defaultMessage: '审批记录（{count}）'}, {count: approval.history.length})}
                    </Text>
                </TouchableOpacity>
                {expanded && approval.history.map((h, idx) => (
                    <View
                        key={idx}
                        style={styles.historyEntry}
                    >
                        <Text style={styles.historyAction}>
                            {h.action === 'Reject' ? '❌' : '✅'} {h.user_name || h.user}
                            {h.workflow_state ? ` · ${h.workflow_state}` : ''}
                        </Text>
                        {Boolean(h.time) && (
                            <Text style={styles.historyTime}>{h.time}</Text>
                        )}
                        {Boolean(h.reason) && (
                            <Text style={styles.historyReason}>{h.reason}</Text>
                        )}
                    </View>
                ))}
            </View>
        );
    };

    const renderCard = (approval: Approval, canAct: boolean) => {
        const key = `${approval.doctype}/${approval.name}`;
        const busy = actingKey === key;
        const active = canAct && !approval.acted_by_me;
        return (
            <View
                key={key}
                style={[styles.card, active && styles.cardMyTurn]}
                testID={`approvals.card.${approval.name}`}
            >
                {active && <View style={styles.cardMyTurnBar}/>}
                <View style={styles.cardTop}>
                    <Text style={styles.docType}>
                        {(DOCTYPE_LABELS as Record<string, string>)[approval.doctype] || approval.doctype}
                    </Text>
                    <Text
                        style={styles.docName}
                        numberOfLines={1}
                        ellipsizeMode='tail'
                    >
                        {approval.name}
                    </Text>
                    {active && (
                        <View style={styles.myTurnTag}>
                            <Text style={styles.myTurnTagText}>
                                {intl.formatMessage({id: 'approvals.your_turn', defaultMessage: '待你审批'})}
                            </Text>
                        </View>
                    )}
                </View>
                <View style={styles.metaRow}>
                    <View style={styles.stateTag}>
                        <Text style={styles.stateTagText}>{approval.workflow_state}</Text>
                    </View>
                    {Boolean(approval.party) && <Text style={styles.metaText}>{approval.party}</Text>}
                    <Text style={styles.metaText}>{formatAmount(approval.grand_total || 0)}</Text>
                    {Boolean(approval.date) && <Text style={styles.metaText}>{approval.date}</Text>}
                </View>
                {renderSteps(approval)}
                {renderHistory(approval)}
                {active && (
                    <View style={styles.actions}>
                        <TouchableOpacity
                            style={[styles.approveBtn, busy && styles.btnDisabled]}
                            onPress={() => doAction(approval, 'Approve')}
                            disabled={busy}
                            activeOpacity={0.7}
                            testID={`approvals.approve.${approval.name}`}
                        >
                            <Text style={styles.btnText}>
                                {intl.formatMessage({id: 'approvals.approve', defaultMessage: '批准'})}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.rejectBtn, busy && styles.btnDisabled]}
                            onPress={() => {
                                setRejectReason('');
                                setRejectTarget(approval);
                            }}
                            disabled={busy}
                            activeOpacity={0.7}
                            testID={`approvals.reject.${approval.name}`}
                        >
                            <Text style={styles.btnTextDanger}>
                                {intl.formatMessage({id: 'approvals.reject', defaultMessage: '驳回'})}
                            </Text>
                        </TouchableOpacity>
                    </View>
                )}
            </View>
        );
    };

    const renderGroup = (title: string, isMyTurn: boolean) => (
        <Text style={[styles.groupTitle, isMyTurn && styles.groupTitleMyTurn]}>
            {title}
        </Text>
    );

    const myTurnItems = approvals.filter((a) => a.my_turn && !a.acted_by_me);
    const inFlowItems = approvals.filter((a) => !(a.my_turn && !a.acted_by_me));

    // ── 驳回理由弹窗 ──
    const renderRejectModal = () => (
        <Modal
            visible={Boolean(rejectTarget)}
            transparent={true}
            animationType='fade'
            onRequestClose={() => {
                setRejectTarget(null);
                setRejectReason('');
            }}
        >
            <View style={styles.modalOverlay}>
                <View style={styles.modalBox}>
                    <Text style={styles.modalTitle}>
                        {intl.formatMessage({id: 'approvals.reject', defaultMessage: '驳回'})}
                        {rejectTarget ? ` · ${rejectTarget.name}` : ''}
                    </Text>
                    <Text style={styles.modalHint}>
                        {intl.formatMessage({id: 'approvals.reject.reason_hint', defaultMessage: '请填写拒绝理由（必填），将通知提单人'})}
                    </Text>
                    <TextInput
                        style={styles.modalInput}
                        value={rejectReason}
                        onChangeText={setRejectReason}
                        maxLength={500}
                        multiline={true}
                        placeholder={intl.formatMessage({id: 'approvals.reject.reason_placeholder', defaultMessage: '例如：金额与合同不符，请修改后重新提交'})}
                        placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                        testID='approvals.reject_reason_input'
                    />
                    <View style={styles.modalBtnRow}>
                        <TouchableOpacity
                            style={[styles.rejectBtn, {backgroundColor: changeOpacity(theme.centerChannelColor, 0.08)}]}
                            onPress={() => {
                                setRejectTarget(null);
                                setRejectReason('');
                            }}
                            activeOpacity={0.7}
                        >
                            <Text style={styles.btnText}>
                                {intl.formatMessage({id: 'mobile.components.select_channel_view.cancel', defaultMessage: '取消'})}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.rejectBtn, !rejectReason.trim() && styles.btnDisabled]}
                            onPress={performReject}
                            disabled={!rejectReason.trim()}
                            activeOpacity={0.7}
                            testID='approvals.reject_confirm'
                        >
                            <Text style={styles.btnTextDanger}>
                                {intl.formatMessage({id: 'approvals.reject', defaultMessage: '驳回'})}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );

    if (loading) {
        return (
            <SafeAreaView
                edges={['left', 'right']}
                style={styles.container}
                testID='approvals.screen'
            >
                <View style={styles.loadingContainer}>
                    <ActivityIndicator
                        color={theme.centerChannelColor}
                        size='large'
                    />
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView
            edges={['left', 'right']}
            style={styles.container}
            testID='approvals.screen'
        >
            <ScrollView
                contentContainerStyle={styles.content}
                refreshControl={(
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={handleRefresh}
                        tintColor={theme.centerChannelColor}
                    />
                )}
            >
                {Boolean(error) && <Text style={styles.errorText}>{error}</Text>}
                {!error && approvals.length === 0 && (
                    <Text style={styles.emptyText}>
                        {intl.formatMessage({id: 'approvals.empty', defaultMessage: '暂无待审批事项'})}
                    </Text>
                )}
                {myTurnItems.length > 0 && (
                    <>
                        {renderGroup(
                            intl.formatMessage({id: 'approvals.group.my_turn', defaultMessage: '待我处理（{count}）'}, {count: myTurnItems.length}),
                            true,
                        )}
                        {myTurnItems.map((a) => renderCard(a, true))}
                    </>
                )}
                {inFlowItems.length > 0 && (
                    <>
                        {renderGroup(
                            intl.formatMessage({id: 'approvals.group.in_flow', defaultMessage: '流程中（{count}）'}, {count: inFlowItems.length}),
                            false,
                        )}
                        {inFlowItems.map((a) => renderCard(a, false))}
                    </>
                )}
            </ScrollView>
            {renderRejectModal()}
        </SafeAreaView>
    );
};

export default ApprovalsScreen;
