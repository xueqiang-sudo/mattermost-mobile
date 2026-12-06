// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * 老库存入库 — 参考出库扫描页（warehouse_inout_screen），从应用 Tab 进入，仅 ERP 企业显示。
 * 与出库的差异：
 *  - 扫描记录按 scanType='legacy_stock_in' 独立存储，raw 原始串即为数据本体
 *  - 上传不选拣货单，一键导入：把原始串列表发给 frappe-sync，
 *    由服务端拆分（€ 分隔）后调用 ERP import_stock
 *  - 服务端返回 failed 清单（按 raw 匹配），对应记录标 failed 可重试
 */

import {useNavigation} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    Vibration,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {MESSAGE_TYPE, SNACK_BAR_TYPE} from '@constants/snack_bar';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {showQrScannerModal} from '@screens/qr_scanner/show_modal';
import {debugLog} from '@store/debug_log';
import {showSnackBar} from '@utils/snack_bar';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    addScanRecord,
    createCurrentSession,
    deleteScanRecords,
    getDistinctScanDates,
    getDistinctScanSessions,
    getScanRecords,
    updateScanRecordStatus,
    type ScanRecord,
} from './scan_database';

import {parseQrCode} from './scan_utils';

const SCAN_TYPE: ScanRecord['scanType'] = 'legacy_stock_in';

type ImportFailed = {
    raw: string;
    reason: string;
};

type ImportResponse = {
    ok: boolean;
    success?: boolean;
    imported?: number;
    stats?: unknown;
    failed?: ImportFailed[];
    error?: string;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {flex: 1, backgroundColor: theme.centerChannelBg},
    scanBtn: {
        backgroundColor: theme.buttonBg,
        borderRadius: 6,
        paddingHorizontal: 12,
        paddingVertical: 6,
        marginRight: 8,
    },
    scanBtnText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonColor,
    },
    filterArea: {paddingHorizontal: 16, paddingTop: 12},
    filterRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 6},
    filterLabel: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.72),
        width: 80,
    },
    selectBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        flex: 1,
    },
    selectText: {
        ...typography('Body', 75),
        color: theme.centerChannelColor,
        flex: 1,
    },
    dropdown: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 6,
        maxHeight: 160,
        marginBottom: 4,
    },
    dropdownItem: {paddingHorizontal: 12, paddingVertical: 8},
    dropdownItemSelected: {backgroundColor: changeOpacity(theme.buttonBg, 0.08)},
    dropdownItemText: {
        ...typography('Body', 75),
        color: theme.centerChannelColor,
    },
    actionRow: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingVertical: 8,
        gap: 8,
    },
    actionBtn: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
    },
    actionBtnText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    deleteBtn: {borderColor: changeOpacity(theme.errorTextColor, 0.4)},
    importBtn: {backgroundColor: theme.buttonBg, borderColor: theme.buttonBg},
    importBtnText: {
        ...typography('Body', 75, 'SemiBold'),
        color: theme.buttonColor,
    },
    disabledBtn: {opacity: 0.5},
    statsBar: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 6,
        gap: 12,
    },
    statsLabel: {
        ...typography('Body', 75, 'SemiBold'),
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
    statsValue: {
        ...typography('Body', 75),
        color: theme.centerChannelColor,
    },
    list: {flex: 1},
    listItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.06),
    },
    checkbox: {
        width: 20,
        height: 20,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.3),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    checkboxChecked: {backgroundColor: theme.buttonBg, borderColor: theme.buttonBg},
    checkboxLocked: {borderColor: changeOpacity(theme.centerChannelColor, 0.15)},
    listIndex: {
        ...typography('Body', 50),
        color: changeOpacity(theme.centerChannelColor, 0.4),
        width: 28,
    },
    listContent: {flex: 1, marginRight: 8},
    listBarcode: {
        ...typography('Body', 75),
        color: theme.centerChannelColor,
    },
    emptyContainer: {alignItems: 'center', paddingVertical: 40},
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.4),
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
    },
    modalContent: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 10,
        padding: 16,
        width: '100%',
    },
    modalTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    modalInput: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.16),
        borderRadius: 6,
        paddingHorizontal: 10,
        paddingVertical: 8,
        color: theme.centerChannelColor,
        ...typography('Body', 100),
    },
    modalActions: {flexDirection: 'row', marginTop: 12, gap: 10},
    modalBtn: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 6,
    },
    modalBtnCancel: {borderWidth: 1, borderColor: changeOpacity(theme.centerChannelColor, 0.2)},
    modalBtnCancelText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    modalBtnConfirm: {backgroundColor: theme.buttonBg},
    modalBtnConfirmText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonColor,
    },
}));

const LegacyStockInScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const styles = getStyleSheet(theme);

    const [records, setRecords] = useState<ScanRecord[]>([]);
    const [scanDate, setScanDate] = useState(() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    });
    const [scanSession, setScanSession] = useState('');
    const [availableDates, setAvailableDates] = useState<string[]>([]);
    const [availableSessions, setAvailableSessions] = useState<string[]>([]);
    const [dateDropdownOpen, setDateDropdownOpen] = useState(false);
    const [sessionDropdownOpen, setSessionDropdownOpen] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isImporting, setIsImporting] = useState(false);
    const [showManualInput, setShowManualInput] = useState(false);
    const [manualInputText, setManualInputText] = useState('');

    // ── Load data ──
    const loadRecords = useCallback(async () => {
        const list = await getScanRecords({scanType: SCAN_TYPE, scanDate, scanSession});
        setRecords(list);
    }, [scanDate, scanSession]);

    const loadDropdowns = useCallback(async () => {
        const dates = await getDistinctScanDates(SCAN_TYPE);
        if (!dates.includes(scanDate)) {
            dates.unshift(scanDate);
        }
        setAvailableDates(dates);

        const sessions = await getDistinctScanSessions(scanDate, SCAN_TYPE);
        if (!sessions.includes(scanSession)) {
            sessions.unshift(scanSession);
        }
        setAvailableSessions(sessions);
    }, [scanDate, scanSession]);

    useEffect(() => {
        const init = async () => {
            const sessions = await getDistinctScanSessions(scanDate, SCAN_TYPE);
            const initialSession = sessions.length > 0 ? sessions[0] : '';
            setScanSession(initialSession);

            const list = await getScanRecords({scanType: SCAN_TYPE, scanDate, scanSession: initialSession || undefined});
            setRecords(list);

            const dates = await getDistinctScanDates(SCAN_TYPE);
            if (!dates.includes(scanDate)) {
                dates.unshift(scanDate);
            }
            setAvailableDates(dates);
            setAvailableSessions(sessions);
        };
        init();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // 切换日期/session 后重新加载
    const skipFirstReload = useRef(true);
    useEffect(() => {
        if (skipFirstReload.current) {
            skipFirstReload.current = false;
            return;
        }
        loadRecords();
    }, [scanDate, scanSession, loadRecords]);

    // 切换日期后刷新 session 下拉
    const skipFirstSessionRefresh = useRef(true);
    useEffect(() => {
        if (skipFirstSessionRefresh.current) {
            skipFirstSessionRefresh.current = false;
            return;
        }
        const refreshSessions = async () => {
            const sessions = await getDistinctScanSessions(scanDate, SCAN_TYPE);
            setAvailableSessions(sessions);
            if (sessions.length > 0 && !sessions.includes(scanSession)) {
                setScanSession(sessions[0]);
            }
        };
        refreshSessions();
    }, [scanDate]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Stats ──
    const stats = useMemo(() => {
        const totalBarcodes = records.length;
        const pendingWeight = records
            .filter((r) => r.status !== 'uploaded')
            .reduce((sum, r) => sum + (r.netWeight || 0), 0);
        return {totalBarcodes, totalWeight: pendingWeight.toFixed(2)};
    }, [records]);

    const pendingCount = useMemo(() => records.filter((r) => r.status === 'pending' || r.status === 'failed').length, [records]);

    // ── Scan handler：记录原始串（解析结果仅作预览字段） ──
    const handleScanResult = useCallback(async (raw: string, sessionOverride?: string) => {
        const targetSession = sessionOverride || scanSession;
        const trimmed = raw.trim();
        if (!trimmed) {
            return;
        }
        debugLog('LegacyStockIn.handleScanResult', {raw: trimmed, targetSession, scanDate});

        // 总码单（9 开头，如 €92605…）：不记录，仅提示
        const parsed = parseQrCode(trimmed);
        if (parsed?.isMasterSheet) {
            Vibration.vibrate([100, 100, 100]);
            showSnackBar({
                barType: SNACK_BAR_TYPE.DEFAULT,
                customMessage: intl.formatMessage({
                    id: 'legacy_stock.master_not_needed',
                    defaultMessage: '不需要扫描总码单',
                }),
                type: MESSAGE_TYPE.ERROR,
                position: 'top',
                ignoreNavigationEvents: true,
            });
            return;
        }

        // 重复检测：原始串完全一致视为重复（拆分在服务端，客户端只认 raw）
        const sessionRecords = await getScanRecords({scanType: SCAN_TYPE});
        const isDuplicate = sessionRecords.some((r) => r.rawScan === trimmed);
        if (isDuplicate) {
            Vibration.vibrate([100, 100, 100]);
            showSnackBar({
                barType: SNACK_BAR_TYPE.DEFAULT,
                customMessage: intl.formatMessage({
                    id: 'warehouse_inout.duplicate_scan_msg',
                    defaultMessage: '该条形码已扫描过',
                }),
                type: MESSAGE_TYPE.ERROR,
                position: 'top',
                ignoreNavigationEvents: true,
            });
            return;
        }

        await addScanRecord({
            scanType: SCAN_TYPE,
            codeSheetNo: '',
            boxNo: '',
            netWeight: 0,
            rawScan: trimmed,
            isMasterSheet: false,
            scanDate,
            scanSession: targetSession,
            status: 'pending',
        });

        const updated = await getScanRecords({scanType: SCAN_TYPE, scanDate, scanSession: targetSession});
        setRecords(updated);
        await loadDropdowns();

        Vibration.vibrate(50);
        showSnackBar({
            barType: SNACK_BAR_TYPE.DEFAULT,
            customMessage: intl.formatMessage({
                id: 'legacy_stock.scan_success',
                defaultMessage: '扫描成功',
            }),
            type: MESSAGE_TYPE.SUCCESS,
            position: 'top',
            ignoreNavigationEvents: true,
        });
    }, [scanDate, scanSession, loadDropdowns, intl]);

    // ── 新扫描：新建 session 后打开连续扫描 ──
    const openScanner = useCallback(async () => {
        const newSession = await createCurrentSession(scanDate, SCAN_TYPE);
        setScanSession(newSession);
        setAvailableSessions((prev) => (prev.includes(newSession) ? prev : [newSession, ...prev]));

        showQrScannerModal(intl, {
            continuousScan: true,
            onScanResultCallback: (value: string) => {
                handleScanResult(value, newSession);
                return true;
            },
        });
    }, [intl, handleScanResult, scanDate]);

    // 继续扫描进当前 session
    const openScannerCurrentSession = useCallback(async () => {
        let targetSession = scanSession;
        if (!targetSession) {
            targetSession = await createCurrentSession(scanDate, SCAN_TYPE);
            setScanSession(targetSession);
            setAvailableSessions((prev) => (prev.includes(targetSession) ? prev : [targetSession, ...prev]));
        }

        showQrScannerModal(intl, {
            continuousScan: true,
            onScanResultCallback: (value: string) => {
                handleScanResult(value, targetSession);
                return true;
            },
        });
    }, [intl, handleScanResult, scanDate, scanSession]);

    // ── 一键导入：raw 串列表 → frappe-sync 服务端拆分 → ERP import_stock ──
    const handleImport = useCallback(async () => {
        const pendingRecords = records.filter((r) => r.status === 'pending' || r.status === 'failed');
        if (pendingRecords.length === 0 || isImporting) {
            return;
        }
        setIsImporting(true);
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const teamId = await getCurrentTeamId(database);
            if (!teamId) {
                Alert.alert(
                    intl.formatMessage({id: 'error', defaultMessage: '错误'}),
                    intl.formatMessage({id: 'legacy_stock.no_team', defaultMessage: '无法获取团队信息'}),
                );
                return;
            }

            const client = NetworkManager.getClient(serverUrl);
            const data = await client.doFetch('/plugins/com.mattermost.frappe-sync/api/legacy-stock/import', {
                method: 'post',
                // 导入是非幂等操作：禁止网络层对 502/504 自动重试，避免同一批数据重复导入 ERP
                noRetry: true,
                body: {
                    team_id: teamId,
                    data: pendingRecords.map((r) => r.rawScan),
                },
            }) as ImportResponse;

            if (!data?.ok) {
                throw new Error(data?.error || intl.formatMessage({id: 'legacy_stock.import_failed', defaultMessage: '导入失败'}));
            }

            // 按服务端返回的 failed 清单（raw 匹配）标记失败，其余标已导入
            const failedRaws = new Set((data.failed || []).map((f) => f.raw));
            const uploadedIds = pendingRecords.filter((r) => !failedRaws.has(r.rawScan)).map((r) => r.id);
            const failedIds = pendingRecords.filter((r) => failedRaws.has(r.rawScan)).map((r) => r.id);
            if (uploadedIds.length > 0) {
                await updateScanRecordStatus(uploadedIds, 'uploaded');
            }
            if (failedIds.length > 0) {
                await updateScanRecordStatus(failedIds, 'failed');
            }

            await loadRecords();
            if (data.success !== false) {
                Alert.alert(
                    intl.formatMessage({id: 'legacy_stock.import_done', defaultMessage: '导入完成'}),
                    intl.formatMessage(
                        {id: 'legacy_stock.import_done_msg', defaultMessage: '已导入 {count} 条记录到 ERP'},
                        {count: data.imported ?? uploadedIds.length},
                    ),
                );
            }
            if (failedIds.length > 0) {
                Alert.alert(
                    intl.formatMessage({id: 'legacy_stock.import_partial', defaultMessage: '部分记录失败'}),
                    (data.failed || []).map((f) => `${f.raw.slice(0, 30)}…: ${f.reason}`).join('\n'),
                );
            }
        } catch (e) {
            // 请求整体失败（网络错误/502 等）：全部标 failed（红色警示图标），可再次一键导入
            try {
                const failedIds = pendingRecords.map((r) => r.id);
                if (failedIds.length > 0) {
                    await updateScanRecordStatus(failedIds, 'failed');
                }
                await loadRecords();
            } catch {
                // 标记失败状态出错时忽略，仍弹出错误提示
            }
            Alert.alert(
                intl.formatMessage({id: 'legacy_stock.import_failed', defaultMessage: '导入失败'}),
                e instanceof Error ? e.message : String(e),
            );
        } finally {
            setIsImporting(false);
        }
    }, [records, serverUrl, isImporting, intl, loadRecords]);

    // ── 删除选中 ──
    const handleDelete = useCallback(async () => {
        if (selectedIds.size === 0) {
            return;
        }
        Alert.alert(
            intl.formatMessage({id: 'warehouse_inout.confirm_delete_title', defaultMessage: '确认删除'}),
            intl.formatMessage(
                {id: 'warehouse_inout.confirm_delete_msg', defaultMessage: '确定要删除选中的 {count} 条记录吗？'},
                {count: selectedIds.size},
            ),
            [
                {text: intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'warehouse_inout.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        await deleteScanRecords(Array.from(selectedIds));
                        setSelectedIds(new Set());
                        await loadRecords();
                        await loadDropdowns();
                    },
                },
            ],
        );
    }, [selectedIds, loadRecords, loadDropdowns, intl]);

    const toggleSelect = useCallback((id: string, status: ScanRecord['status']) => {
        if (status === 'uploaded') {
            return;
        }
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    }, []);

    // ── 人工输入：粘贴完整原始串 ──
    const handleManualInput = useCallback(async () => {
        const input = manualInputText.trim();
        if (!input) {
            return;
        }
        setShowManualInput(false);
        setManualInputText('');
        await handleScanResult(input);
    }, [manualInputText, handleScanResult]);

    // ── Render list item ──
    const renderRecord = useCallback(({item, index}: {item: ScanRecord; index: number}) => {
        const isSelected = selectedIds.has(item.id);
        const isUploaded = item.status === 'uploaded';
        const statusIcon = isUploaded ? 'check-circle' : item.status === 'failed' ? 'alert-circle-outline' : 'check-circle-outline';
        const statusIconColor = isUploaded ? '#4CAF50' : item.status === 'failed' ? '#F44336' : changeOpacity(theme.centerChannelColor, 0.4);

        return (
            <TouchableOpacity
                style={[styles.listItem, isSelected && {backgroundColor: changeOpacity(theme.buttonBg, 0.06)}]}
                onPress={() => toggleSelect(item.id, item.status)}
                disabled={isUploaded}
            >
                <View style={[styles.checkbox, isSelected && styles.checkboxChecked, isUploaded && styles.checkboxLocked]}>
                    {isSelected && <CompassIcon name='check' size={14} color='#fff'/>}
                    {isUploaded && <CompassIcon name='lock' size={12} color={changeOpacity(theme.centerChannelColor, 0.3)}/>}
                </View>
                <Text style={styles.listIndex}>{index + 1}</Text>
                <View style={styles.listContent}>
                    <Text style={styles.listBarcode} numberOfLines={1}>
                        {item.rawScan}
                    </Text>
                </View>
                <CompassIcon name={statusIcon} size={20} color={statusIconColor}/>
            </TouchableOpacity>
        );
    }, [selectedIds, theme, styles, toggleSelect]);

    const keyExtractor = useCallback((item: ScanRecord) => item.id, []);

    const title = intl.formatMessage({id: 'legacy_stock.title', defaultMessage: '老库存入库'});
    const navigation = useNavigation();

    // 导航栏标题 + 右上角「新扫描」按钮（同出库页：自绘 header 在 stack 内会与系统导航栏重复）
    useLayoutEffect(() => {
        navigation.setOptions({
            title,
            headerRight: () => (
                <TouchableOpacity style={styles.scanBtn} onPress={openScanner} activeOpacity={0.8}>
                    <Text style={styles.scanBtnText}>
                        {intl.formatMessage({id: 'warehouse_inout.new_scan', defaultMessage: '新扫描'})}
                    </Text>
                </TouchableOpacity>
            ),
        });
    }, [navigation, title, openScanner, intl, styles]);

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>

            {/* Date & Session dropdowns */}
            <View style={styles.filterArea}>
                <View style={styles.filterRow}>
                    <Text style={styles.filterLabel}>
                        {intl.formatMessage({id: 'warehouse_inout.scan_date', defaultMessage: '扫描日期'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => {
                            setSessionDropdownOpen(false);
                            setDateDropdownOpen(!dateDropdownOpen);
                        }}
                    >
                        <Text style={styles.selectText}>{scanDate}</Text>
                        <CompassIcon name={dateDropdownOpen ? 'menu-up' : 'menu-down'} size={18} color={changeOpacity(theme.centerChannelColor, 0.48)}/>
                    </TouchableOpacity>
                </View>
                {dateDropdownOpen && (
                    <ScrollView style={styles.dropdown} nestedScrollEnabled={true}>
                        {availableDates.map((d) => (
                            <TouchableOpacity
                                key={d}
                                style={[styles.dropdownItem, scanDate === d && styles.dropdownItemSelected]}
                                onPress={() => {
                                    setScanDate(d);
                                    setDateDropdownOpen(false);
                                }}
                            >
                                <Text style={styles.dropdownItemText}>{d}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                )}

                <View style={styles.filterRow}>
                    <Text style={styles.filterLabel}>
                        {intl.formatMessage({id: 'warehouse_inout.current_scan', defaultMessage: '当前扫描'})}
                    </Text>
                    <TouchableOpacity
                        style={styles.selectBtn}
                        onPress={() => {
                            setDateDropdownOpen(false);
                            setSessionDropdownOpen(!sessionDropdownOpen);
                        }}
                    >
                        <Text style={styles.selectText}>{scanSession}</Text>
                        <CompassIcon name={sessionDropdownOpen ? 'menu-up' : 'menu-down'} size={18} color={changeOpacity(theme.centerChannelColor, 0.48)}/>
                    </TouchableOpacity>
                </View>
                {sessionDropdownOpen && (
                    <ScrollView style={styles.dropdown} nestedScrollEnabled={true}>
                        {availableSessions.map((s) => (
                            <TouchableOpacity
                                key={s}
                                style={[styles.dropdownItem, scanSession === s && styles.dropdownItemSelected]}
                                onPress={() => {
                                    setScanSession(s);
                                    setSessionDropdownOpen(false);
                                }}
                            >
                                <Text style={styles.dropdownItemText}>{s}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                )}
            </View>

            {/* Action buttons */}
            <View style={styles.actionRow}>
                <TouchableOpacity style={styles.actionBtn} onPress={openScannerCurrentSession}>
                    <Text style={styles.actionBtnText}>
                        {intl.formatMessage({id: 'warehouse_inout.scan', defaultMessage: '扫描'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => setShowManualInput(true)}>
                    <Text style={styles.actionBtnText}>
                        {intl.formatMessage({id: 'warehouse_inout.manual_input', defaultMessage: '人工输入'})}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.actionBtn, styles.deleteBtn, selectedIds.size === 0 && styles.disabledBtn]}
                    onPress={handleDelete}
                    disabled={selectedIds.size === 0}
                >
                    <Text style={styles.actionBtnText}>
                        {intl.formatMessage({id: 'warehouse_inout.delete', defaultMessage: '删除'})}
                        {selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.actionBtn, styles.importBtn, (isImporting || pendingCount === 0) && styles.disabledBtn]}
                    onPress={handleImport}
                    disabled={isImporting || pendingCount === 0}
                >
                    {isImporting ? (
                        <ActivityIndicator size='small' color='#fff'/>
                    ) : (
                        <Text style={styles.importBtnText}>
                            {intl.formatMessage({id: 'legacy_stock.import', defaultMessage: '一键导入'})}
                            {pendingCount > 0 ? ` (${pendingCount})` : ''}
                        </Text>
                    )}
                </TouchableOpacity>
            </View>

            {/* Stats */}
            <View style={styles.statsBar}>
                <Text style={styles.statsLabel}>
                    {intl.formatMessage({id: 'warehouse_inout.subtotal', defaultMessage: '小计'})}
                </Text>
                <Text style={styles.statsValue}>
                    {intl.formatMessage({id: 'warehouse_inout.barcode_count', defaultMessage: '条码数'})}:{stats.totalBarcodes}
                </Text>
                <Text style={styles.statsValue}>
                    {intl.formatMessage({id: 'legacy_stock.pending', defaultMessage: '待导入'})}:{pendingCount}
                </Text>
            </View>

            {/* Record list */}
            <FlatList
                data={records}
                renderItem={renderRecord}
                keyExtractor={keyExtractor}
                style={styles.list}
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <Text style={styles.emptyText}>
                            {intl.formatMessage({id: 'warehouse_inout.no_records', defaultMessage: '暂无扫描记录'})}
                        </Text>
                    </View>
                }
            />

            {/* Manual input modal */}
            <Modal
                visible={showManualInput}
                transparent={true}
                animationType='fade'
                onRequestClose={() => setShowManualInput(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContent}>
                        <Text style={styles.modalTitle}>
                            {intl.formatMessage({id: 'legacy_stock.manual_input_title', defaultMessage: '输入原始条码串'})}
                        </Text>
                        <TextInput
                            style={styles.modalInput}
                            value={manualInputText}
                            onChangeText={setManualInputText}
                            placeholder='€2605…€0280€…€AA'
                            placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            autoFocus={true}
                            multiline={true}
                        />
                        <View style={styles.modalActions}>
                            <TouchableOpacity
                                style={[styles.modalBtn, styles.modalBtnCancel]}
                                onPress={() => {
                                    setShowManualInput(false);
                                    setManualInputText('');
                                }}
                            >
                                <Text style={styles.modalBtnCancelText}>
                                    {intl.formatMessage({id: 'mobile.cancel', defaultMessage: '取消'})}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.modalBtnConfirm ? styles.modalBtn : styles.modalBtn}
                                onPress={handleManualInput}
                                disabled={!manualInputText.trim()}
                            >
                                <Text style={styles.modalBtnConfirmText}>
                                    {intl.formatMessage({id: 'warehouse_inout.confirm', defaultMessage: '确认'})}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

export default LegacyStockInScreen;
