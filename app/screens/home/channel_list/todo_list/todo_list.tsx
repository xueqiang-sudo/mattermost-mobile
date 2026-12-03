// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.

import {useIsFocused} from '@react-navigation/native';
import React, {useCallback, useEffect, useState} from 'react';
import {Freeze} from 'react-freeze';
import {useIntl} from 'react-intl';
import {
    ActivityIndicator,
    Alert,
    DeviceEventEmitter,
    FlatList,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import {switchToChannelById} from '@actions/remote/channel';
import CompassIcon from '@components/compass_icon';
import {Events} from '@constants';
import {useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import DatabaseManager from '@database/manager';
import {getCurrentTeamId} from '@queries/servers/system';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {
    fetchUserTodos,
    updateTodo,
    deleteTodo,
    type UserTodo,
} from '../../apps/api';

// ---- Component ----

type Props = {
    currentUserId?: string;
};

type GroupedTodos = {
    channelId: string;
    channelName: string;
    todos: UserTodo[];
};

const TodoList = ({currentUserId: _currentUserId}: Props) => {
    const intl = useIntl();
    const theme = useTheme();
    const serverUrl = useServerUrl();
    const style = getStyleSheet(theme);
    const isFocused = useIsFocused();

    const [loading, setLoading] = useState(true);
    const [groupedTodos, setGroupedTodos] = useState<GroupedTodos[]>([]);
    const [teamId, setTeamId] = useState('');

    // Edit state
    const [editTodo, setEditTodo] = useState<UserTodo | null>(null);
    const [editText, setEditText] = useState('');

    const loadTodos = useCallback(async () => {
        setLoading(true);
        try {
            const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
            const tid = await getCurrentTeamId(database);
            setTeamId(tid || '');
            const todos = await fetchUserTodos(serverUrl, tid || undefined);

            // Group by channel_id
            const groupMap = new Map<string, GroupedTodos>();
            for (const t of todos) {
                const cid = t.channel_id || '__unknown__';
                if (!groupMap.has(cid)) {
                    groupMap.set(cid, {
                        channelId: t.channel_id,
                        channelName: t.channel_name || intl.formatMessage({id: 'todo.unknown_channel', defaultMessage: '未知群组'}),
                        todos: [],
                    });
                }
                groupMap.get(cid)!.todos.push(t);
            }
            setGroupedTodos(Array.from(groupMap.values()));
            const pendingCount = todos.filter(t => !t.text.startsWith('✅ ')).length;
            DeviceEventEmitter.emit(Events.TODO_LIST_UPDATED, pendingCount > 0);
        } catch {
            // silently handle
        } finally {
            setLoading(false);
        }
    }, [serverUrl, intl]);

    useEffect(() => {
        if (isFocused) loadTodos();
    }, [isFocused, loadTodos]);

    // Status toggle
    const handleToggle = useCallback(async (todo: UserTodo) => {
        if (!teamId) return;
        const isCompleted = todo.text.startsWith('✅ ');
        const newText = isCompleted ? todo.text.replace('✅ ', '') : '✅ ' + todo.text;
        try {
            await updateTodo(serverUrl, teamId, todo.channel_id, todo.lineNumber, newText);
            loadTodos();
        } catch { /* ignore */ }
    }, [serverUrl, teamId, loadTodos]);

    // Delete
    const handleDelete = useCallback((todo: UserTodo) => {
        Alert.alert(
            intl.formatMessage({id: 'todo.delete_title', defaultMessage: '删除待办'}),
            intl.formatMessage({id: 'todo.delete_message', defaultMessage: '确定删除「{text}」？'}, {text: todo.text}),
            [
                {text: intl.formatMessage({id: 'todo.cancel', defaultMessage: '取消'}), style: 'cancel'},
                {
                    text: intl.formatMessage({id: 'todo.delete', defaultMessage: '删除'}),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await deleteTodo(serverUrl, teamId, todo.channel_id, todo.lineNumber);
                            loadTodos();
                        } catch { /* ignore */ }
                    },
                },
            ],
        );
    }, [serverUrl, teamId, loadTodos, intl]);

    // Edit
    const handleStartEdit = useCallback((todo: UserTodo) => {
        setEditTodo(todo);
        setEditText(todo.text.replace(/^[✅☑]\s*/, ''));
    }, []);

    const handleSaveEdit = useCallback(async () => {
        if (!editTodo || !teamId || !editText.trim()) return;
        try {
            await updateTodo(serverUrl, teamId, editTodo.channel_id, editTodo.lineNumber, editText.trim());
            setEditTodo(null);
            setEditText('');
            loadTodos();
        } catch { /* ignore */ }
    }, [editTodo, teamId, editText, serverUrl, loadTodos]);

    // Navigate to channel
    const handleGoToChannel = useCallback((channelId: string) => {
        if (!channelId || !teamId) return;
        switchToChannelById(serverUrl, channelId);
    }, [serverUrl, teamId]);

    // Render a single todo item
    const renderTodoItem = useCallback((todo: UserTodo) => {
        const isCompleted = todo.text.startsWith('✅ ') || todo.text.startsWith('☑ ');
        const displayText = isCompleted ? todo.text.replace(/^(✅|☑)\s+/, '') : todo.text;

        return (
            <TouchableOpacity
                style={style.todoItem}
                onPress={() => handleGoToChannel(todo.channel_id)}
                onLongPress={() => handleStartEdit(todo)}
                activeOpacity={0.7}
            >
                <TouchableOpacity
                    style={style.checkbox}
                    onPress={() => handleToggle(todo)}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                >
                    <CompassIcon
                        name={isCompleted ? 'check-circle' : 'check-circle-outline'}
                        size={20}
                        color={isCompleted ? '#4CAF50' : changeOpacity(theme.centerChannelColor, 0.35)}
                    />
                </TouchableOpacity>
                <Text
                    style={[style.todoText, isCompleted && style.todoTextCompleted]}
                    numberOfLines={2}
                >
                    {displayText}
                </Text>
                <TouchableOpacity
                    style={style.deleteBtn}
                    onPress={() => handleDelete(todo)}
                    hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                >
                    <CompassIcon name='close' size={16} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
                </TouchableOpacity>
            </TouchableOpacity>
        );
    }, [style, handleToggle, handleDelete, handleStartEdit, handleGoToChannel, theme]);

    // Render a channel group
    const renderGroup = useCallback(({item}: {item: GroupedTodos}) => (
        <View style={style.groupCard}>
            <TouchableOpacity
                style={style.groupHeader}
                onPress={() => handleGoToChannel(item.channelId)}
                activeOpacity={0.7}
            >
                <CompassIcon name='pound' size={16} color={theme.buttonBg}/>
                <Text style={style.groupName} numberOfLines={1}>{item.channelName}</Text>
                <Text style={style.groupCount}>
                    {item.todos.length}{intl.formatMessage({id: 'todo.count', defaultMessage: '项'})}
                </Text>
                <CompassIcon name='chevron-right' size={16} color={changeOpacity(theme.centerChannelColor, 0.2)}/>
            </TouchableOpacity>
            {item.todos.map((todo) => (
                <View key={`${todo.channel_id}_${todo.lineNumber}`}>
                    {renderTodoItem(todo)}
                </View>
            ))}
        </View>
    ), [style, handleGoToChannel, renderTodoItem, theme, intl]);

    const keyExtractor = useCallback((item: GroupedTodos) => item.channelId || 'unknown', []);

    return (
        <Freeze freeze={!isFocused}>
            <SafeAreaView edges={['left', 'right']} style={style.container}>
                {/* Edit modal */}
                {editTodo && (
                    <View style={style.editOverlay}>
                        <View style={style.editCard}>
                            <Text style={style.editTitle}>
                                {intl.formatMessage({id: 'todo.edit', defaultMessage: '编辑待办'})}
                            </Text>
                            <TextInput
                                style={style.editInput}
                                value={editText}
                                onChangeText={setEditText}
                                autoFocus={true}
                                placeholder={intl.formatMessage({id: 'todo.edit_placeholder', defaultMessage: '输入待办内容...'})}
                                placeholderTextColor={changeOpacity(theme.centerChannelColor, 0.4)}
                            />
                            <View style={style.editActions}>
                                <TouchableOpacity
                                    style={style.editCancelBtn}
                                    onPress={() => { setEditTodo(null); setEditText(''); }}
                                >
                                    <Text style={style.editCancelText}>
                                        {intl.formatMessage({id: 'todo.cancel', defaultMessage: '取消'})}
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={style.editSaveBtn} onPress={handleSaveEdit}>
                                    <Text style={style.editSaveText}>
                                        {intl.formatMessage({id: 'todo.save', defaultMessage: '保存'})}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                )}

                {loading ? (
                    <View style={style.loadingContainer}>
                        <ActivityIndicator size='large' color={theme.buttonBg}/>
                    </View>
                ) : (
                    <FlatList
                        data={groupedTodos}
                        keyExtractor={keyExtractor}
                        renderItem={renderGroup}
                        contentContainerStyle={style.listContent}
                        refreshing={loading}
                        onRefresh={loadTodos}
                        ListEmptyComponent={
                            <View style={style.emptyContainer}>
                                <CompassIcon name='format-list-bulleted' size={48} color={changeOpacity(theme.centerChannelColor, 0.2)}/>
                                <Text style={style.emptyText}>
                                    {intl.formatMessage({id: 'todo.empty', defaultMessage: '暂无待办事项'})}
                                </Text>
                            </View>
                        }
                    />
                )}
            </SafeAreaView>
        </Freeze>
    );
};

// ---- Styles ----

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    listContent: {
        padding: 12,
        paddingBottom: 32,
        flexGrow: 1,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 80,
    },
    emptyText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 12,
    },

    // Group card
    groupCard: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 10,
        marginBottom: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: changeOpacity(theme.centerChannelColor, 0.08),
        overflow: 'hidden',
    },
    groupHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: changeOpacity(theme.buttonBg, 0.04),
        gap: 6,
    },
    groupName: {
        flex: 1,
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonBg,
    },
    groupCount: {
        ...typography('Body', 50),
        color: changeOpacity(theme.buttonBg, 0.6),
    },

    // Todo item
    todoItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: changeOpacity(theme.centerChannelColor, 0.05),
    },
    checkbox: {
        marginRight: 10,
    },
    todoText: {
        flex: 1,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
    },
    todoTextCompleted: {
        color: changeOpacity(theme.centerChannelColor, 0.4),
        textDecorationLine: 'line-through',
    },
    deleteBtn: {
        padding: 4,
        marginLeft: 8,
    },

    // Edit overlay
    editOverlay: {
        position: 'absolute',
        top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.4)',
        zIndex: 10,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },
    editCard: {
        width: '100%',
        backgroundColor: theme.centerChannelBg,
        borderRadius: 14,
        padding: 20,
    },
    editTitle: {
        ...typography('Heading', 100, 'SemiBold'),
        color: theme.centerChannelColor,
        marginBottom: 12,
    },
    editInput: {
        borderWidth: 1,
        borderColor: changeOpacity(theme.centerChannelColor, 0.15),
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        ...typography('Body', 100),
        color: theme.centerChannelColor,
        marginBottom: 16,
    },
    editActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 12,
    },
    editCancelBtn: {
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    editCancelText: {
        ...typography('Body', 100),
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
    editSaveBtn: {
        paddingHorizontal: 20,
        paddingVertical: 8,
        backgroundColor: theme.buttonBg,
        borderRadius: 8,
    },
    editSaveText: {
        ...typography('Body', 100, 'SemiBold'),
        color: theme.buttonColor,
    },
}));

export default TodoList;