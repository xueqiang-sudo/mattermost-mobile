// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 崩溃排查测试：单击图谱节点 → 详情面板渲染 + 双击检测的 JS 层验证。
// 718（2.40.0）iOS 实测单击节点 SIGABRT（主线程 RCTFatal 形态、面板未闪现），
// 本测试覆盖纯 JS 渲染路径，排除/确认 GraphDetailPanel 与 handleNodePress 抛错。

import {render} from '@testing-library/react-native';
import React from 'react';

import GraphDetailPanel from '../graph_detail_panel';
import KnowledgeGraph from '../knowledge_graph';

jest.mock('@context/theme', () => ({
    useTheme: () => ({
        centerChannelColor: '#111111',
        centerChannelBg: '#ffffff',
        buttonBg: '#2389f2',
        onlineIndicator: '#00d68f',
        errorTextColor: '#ff0000',
    }),
}));

jest.mock('@utils/theme', () => ({
    changeOpacity: (c: string) => c,
    makeStyleSheetFromTheme: (f: any) => (theme: any) => f(theme),
}));

jest.mock('react-intl', () => ({
    useIntl: () => ({
        locale: 'zh-CN',
        formatMessage: ({defaultMessage}: any) => defaultMessage,
    }),
}));

jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));

const entity = {name: '客户A', summary: '重要客户', uuid: 'uuid-1', attributes: {}};

describe('GraphDetailPanel', () => {
    test('非中心实体：渲染名称/摘要/聚焦按钮/双击提示', () => {
        const {getByText} = render(
            <GraphDetailPanel
                entity={entity}
                isCenter={false}
                onActivate={jest.fn()}
                onClose={jest.fn()}
            />,
        );

        expect(getByText('客户A')).toBeTruthy();
        expect(getByText('重要客户')).toBeTruthy();
        expect(getByText('聚焦')).toBeTruthy();
        expect(getByText('双击跳转到该实体')).toBeTruthy();
    });

    test('中心实体：不显示聚焦按钮和双击提示', () => {
        const {queryByText} = render(
            <GraphDetailPanel
                entity={entity}
                isCenter={true}
                onActivate={jest.fn()}
                onClose={jest.fn()}
            />,
        );

        expect(queryByText('聚焦')).toBeNull();
        expect(queryByText('双击跳转到该实体')).toBeNull();
    });

    test('summary 为空字符串时正常渲染', () => {
        expect(() => render(
            <GraphDetailPanel
                entity={{...entity, summary: ''}}
                isCenter={false}
                onActivate={jest.fn()}
                onClose={jest.fn()}
            />,
        )).not.toThrow();
    });
});

describe('KnowledgeGraph', () => {
    const entities = [
        {name: '中心', summary: '', uuid: 'uuid-c', attributes: {}},
        {name: '邻居', summary: '', uuid: 'uuid-1', attributes: {}},
        {name: '其它', summary: '', uuid: 'uuid-2', attributes: {}},
    ];
    const relations = [
        {source: 'uuid-c', target: 'uuid-1', relation_type: '相关', summary: '', uuid: 'rel-1'},
    ];

    test('渲染不抛错', () => {
        const theme = {
            centerChannelColor: '#111111',
            centerChannelBg: '#ffffff',
            buttonBg: '#2389f2',
            onlineIndicator: '#00d68f',
        };
        expect(() => render(
            <KnowledgeGraph
                entities={entities}
                relations={relations}
                selectedUuid={'uuid-c'}
                onSelectEntity={jest.fn()}
                onEntityActivate={jest.fn()}
                theme={theme as any}
                height={420}
            />,
        )).not.toThrow();
    });
});
