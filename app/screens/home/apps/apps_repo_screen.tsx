// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 资料库 — 知识库 + 云盘 入口页

import {useNavigation} from '@react-navigation/native';
import {type StackNavigationProp} from '@react-navigation/stack';
import React, {useLayoutEffect} from 'react';
import {useIntl} from 'react-intl';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';
import {typography} from '@utils/typography';

import {type AppsStackParamList} from './apps_stack_param_list';

const getStyleSheet = makeStyleSheetFromTheme((theme: any) => ({
    container: {
        flex: 1,
        backgroundColor: theme.centerChannelBg,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 16,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.08),
    },
    itemIcon: {
        width: 44,
        height: 44,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 14,
    },
    itemContent: {
        flex: 1,
    },
    itemTitle: {
        ...typography('Body', 200, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    itemDesc: {
        ...typography('Body', 75),
        color: changeOpacity(theme.centerChannelColor, 0.5),
        marginTop: 2,
    },
}));

const AppsRepoScreen = () => {
    const intl = useIntl();
    const theme = useTheme();
    const navigation = useNavigation<StackNavigationProp<AppsStackParamList>>();
    const style = getStyleSheet(theme);

    useLayoutEffect(() => {
        navigation.setOptions({title: intl.formatMessage({id: 'apps.repo', defaultMessage: '资料库'})});
    }, [navigation, intl]);

    const items = [
        {
            key: 'knowledge_base',
            icon: 'file-document-outline',
            color: '#FF5722',
            title: intl.formatMessage({id: 'apps.knowledge_base', defaultMessage: '知识库'}),
            desc: intl.formatMessage({id: 'apps.knowledge_base_desc', defaultMessage: '浏览和管理团队知识文档'}),
            screen: Screens.APPS_KNOWLEDGE_BASE,
        },
        {
            key: 'cloud_drive',
            icon: 'folder-outline',
            color: '#2196F3',
            title: intl.formatMessage({id: 'apps.cloud_drive', defaultMessage: '云盘'}),
            desc: intl.formatMessage({id: 'apps.cloud_drive_desc', defaultMessage: '企业文件存储与共享'}),
            screen: Screens.APPS_CLOUD_DRIVE,
        },
    ];

    return (
        <SafeAreaView edges={['bottom', 'left', 'right']} style={style.container}>
            <ScrollView style={style.container}>
                {items.map((item) => (
                    <TouchableOpacity
                        key={item.key}
                        style={style.item}
                        onPress={() => navigation.navigate(item.screen as any)}
                        activeOpacity={0.7}
                    >
                        <View style={[style.itemIcon, {backgroundColor: changeOpacity(item.color, 0.12)}]}>
                            <CompassIcon name={item.icon} size={22} color={item.color}/>
                        </View>
                        <View style={style.itemContent}>
                            <Text style={style.itemTitle}>{item.title}</Text>
                            <Text style={style.itemDesc}>{item.desc}</Text>
                        </View>
                        <CompassIcon name='chevron-right' size={20} color={changeOpacity(theme.centerChannelColor, 0.3)}/>
                    </TouchableOpacity>
                ))}
            </ScrollView>
        </SafeAreaView>
    );
};

export default AppsRepoScreen;