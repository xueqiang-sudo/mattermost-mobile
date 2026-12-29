// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {cacheDirectory, readAsStringAsync} from 'expo-file-system';
import React, {useCallback, useState} from 'react';
import {Clipboard, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import useAndroidHardwareBackHandler from '@hooks/android_back_handler';
import {getDebugEntries, clearDebugLog, readPersistedLog} from '@store/debug_log';
import {resetToHome} from '@screens/navigation';

import type {AvailableScreens} from '@typings/screens/navigation';

type Props = {
    componentId?: AvailableScreens;
    // react-navigation 传入（应用tab内作为普通stack页打开时）；RNN root 模式无此 prop
    navigation?: {goBack: () => void};
};

const DebugScreen = ({componentId, navigation}: Props) => {
    const [refreshKey, setRefreshKey] = useState(0);
    const [showFileLog, setShowFileLog] = useState(false);
    const [fileLogContent, setFileLogContent] = useState('');
    const entries = getDebugEntries();
    const inStack = Boolean(navigation);

    const handleCopy = useCallback(() => {
        const text = entries.map((e) => `[${e.time}] [${e.tag}] ${e.message}`).join('\n');
        Clipboard.setString(text);
    }, [entries]);

    const handleShowFileLog = useCallback(async () => {
        const content = await readPersistedLog();

        // Android 原生崩溃日志：MainApplication 的 CrashHandler 把未捕获 Java
        // 异常写入 cacheDir/native_privacy.log（崩溃重启后仍在）——无 adb 取证用；
        // native 层崩溃（SIGSEGV 等）不在此文件，仍需 logcat
        let nativeCrash = '';
        if (Platform.OS === 'android') {
            try {
                const native = await readAsStringAsync(`${cacheDirectory}native_privacy.log`);
                if (native) {
                    nativeCrash = `\n\n═══ 原生崩溃日志（native_privacy.log 尾部）═══\n${native.slice(-3000)}`;
                }
            } catch {
                // 文件不存在或读取失败
            }
        }

        setFileLogContent((content || '(文件日志为空)') + nativeCrash);
        setShowFileLog(true);
    }, []);

    const handleCopyFileLog = useCallback(() => {
        Clipboard.setString(fileLogContent);
    }, [fileLogContent]);

    const handleClear = useCallback(() => {
        clearDebugLog();
        setRefreshKey((k) => k + 1);
    }, []);

    const handleClose = useCallback(() => {
        if (navigation) {
            navigation.goBack();
        } else {
            resetToHome();
        }
    }, [navigation]);

    useAndroidHardwareBackHandler(componentId, handleClose);

    return (
        <SafeAreaView style={styles.container} edges={inStack ? ['bottom'] : ['top', 'bottom']}>
            <View style={styles.header}>
                {!inStack && <Text style={styles.title}>🔍 Debug Log ({entries.length})</Text>}
                <View style={styles.buttons}>
                    {!inStack && (
                        <TouchableOpacity style={[styles.button, styles.closeButton]} onPress={handleClose}>
                            <Text style={styles.buttonText}>✕ Close</Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity style={styles.button} onPress={handleShowFileLog}>
                        <Text style={styles.buttonText}>文件日志</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.button} onPress={handleCopy}>
                        <Text style={styles.buttonText}>Copy</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.button} onPress={handleClear}>
                        <Text style={styles.buttonText}>Clear</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.button, styles.refreshButton]}
                        onPress={() => setRefreshKey((k) => k + 1)}
                    >
                        <Text style={styles.buttonText}>↻</Text>
                    </TouchableOpacity>
                </View>
            </View>
            {showFileLog && (
                <View style={styles.fileLogOverlay}>
                    <View style={styles.fileLogHeader}>
                        <Text style={styles.fileLogTitle}>📁 文件日志（持久化）</Text>
                        <View style={styles.buttons}>
                            <TouchableOpacity style={styles.button} onPress={handleCopyFileLog}>
                                <Text style={styles.buttonText}>复制</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.button, styles.closeButton]} onPress={() => setShowFileLog(false)}>
                                <Text style={styles.buttonText}>关闭</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                    <ScrollView style={styles.scroll}>
                        <Text style={styles.message}>{fileLogContent}</Text>
                    </ScrollView>
                </View>
            )}
            <ScrollView style={styles.scroll} key={refreshKey}>
                {entries.length === 0 && (
                    <Text style={styles.empty}>No debug entries yet.</Text>
                )}
                {entries.map((entry, idx) => (
                    <View key={idx} style={styles.row}>
                        <Text style={styles.time}>{entry.time}</Text>
                        <Text style={styles.tag}>[{entry.tag}]</Text>
                        <Text style={entry.tag === 'ERROR' ? styles.errorMsg : styles.message}>
                            {typeof entry.message === 'string' ? entry.message : String(entry.message)}
                        </Text>
                    </View>
                ))}
            </ScrollView>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#1a1a2e',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: '#16213e',
        borderBottomWidth: 1,
        borderBottomColor: '#0f3460',
    },
    title: {
        color: '#e94560',
        fontSize: 16,
        fontWeight: 'bold',
    },
    buttons: {
        flexDirection: 'row',
        gap: 8,
    },
    button: {
        backgroundColor: '#0f3460',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 6,
    },
    refreshButton: {
        paddingHorizontal: 10,
    },
    closeButton: {
        backgroundColor: '#e94560',
    },
    buttonText: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '600',
    },
    scroll: {
        flex: 1,
        paddingHorizontal: 8,
        paddingVertical: 4,
    },
    empty: {
        color: '#888',
        textAlign: 'center',
        marginTop: 40,
        fontSize: 14,
    },
    row: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingVertical: 2,
        borderBottomWidth: 0.5,
        borderBottomColor: '#1a1a3e',
        gap: 4,
    },
    time: {
        color: '#53a8b6',
        fontSize: 11,
        fontFamily: 'monospace',
    },
    tag: {
        color: '#e94560',
        fontSize: 11,
        fontWeight: 'bold',
        fontFamily: 'monospace',
    },
    message: {
        color: '#d4d4d4',
        fontSize: 11,
        fontFamily: 'monospace',
        flex: 1,
    },
    errorMsg: {
        color: '#ff6b6b',
        fontSize: 11,
        fontFamily: 'monospace',
        flex: 1,
        fontWeight: 'bold',
    },
    fileLogOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: '#1a1a2e',
        zIndex: 10,
    },
    fileLogHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: '#16213e',
        borderBottomWidth: 1,
        borderBottomColor: '#0f3460',
    },
    fileLogTitle: {
        color: '#07C160',
        fontSize: 16,
        fontWeight: 'bold',
    },
});

export default DebugScreen;
