// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Wrapper: AI 助手聊天页下拉菜单进入的客户/产品/打样/订单/流水账页面
// （RNN 独立推栈，本地 NavigationContainer + 嵌套 Stack，
// 屏幕集合与 workspace_stack 的 my_crm 注册保持一致）
//
// 根路由（嵌套栈无上级可退）的 header 左上角放返回键，popTopScreen
// 退掉整个 wrapper 回到机器人聊天页；非根路由走默认的栈内返回。

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React, {useCallback} from 'react';
import {TouchableOpacity} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {popTopScreen} from '@screens/navigation';
import {getChatListBackdropColor} from '@utils/theme';

import MyCrmContactDetailScreen from './my_crm_detail_screen';
import MyCrmContactFormScreen from './my_crm_form_screen';
import MyCrmListScreen from './my_crm_list_screen';
import MyLedgerFormScreen from './my_ledger_form_screen';
import MyLedgerScreen from './my_ledger_screen';
import MyOrderFormScreen from './my_order_form_screen';
import MyOrdersScreen from './my_orders_screen';
import MyProductFormScreen from './my_product_form_screen';
import MyProductsScreen from './my_products_screen';
import MySampleDetailScreen from './my_sample_detail_screen';
import MySampleFormScreen from './my_sample_form_screen';
import MySamplesScreen from './my_samples_screen';

const Stack = createStackNavigator();

type Props = {
    /** 初始路由（菜单项传入，如 Screens.MY_CRM_PRODUCTS） */
    initialRoute?: string;

    /** 初始路由参数（如联系人页的 {type: 'customer' | 'supplier'}） */
    initialParams?: Record<string, unknown>;
};

export default function MyCollabWrapper({initialRoute, initialParams}: Props) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    const rootBack = useCallback(() => {
        popTopScreen();
    }, []);

    /** 根路由返回键：退整个 wrapper 回机器人聊天页（非根路由用默认栈内返回） */
    const withRootBack = (title: string) => ({navigation}: {navigation: {canGoBack: () => boolean}}) => {
        if (navigation.canGoBack()) {
            return {title};
        }
        return {
            title,
            headerLeft: () => (
                <TouchableOpacity
                    onPress={rootBack}
                    style={{paddingHorizontal: 8, paddingVertical: 6}}
                    hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                    testID='my_collab.root_back'
                >
                    <CompassIcon
                        name='arrow-left'
                        size={24}
                        color={theme.centerChannelColor}
                    />
                </TouchableOpacity>
            ),
        };
    };

    return (
        <NavigationContainer
            theme={{
                ...DefaultTheme,
                colors: {
                    ...DefaultTheme.colors,
                    background: 'transparent',
                },
            }}
        >
            <Stack.Navigator
                initialRouteName={initialRoute || Screens.MY_CRM_PRODUCTS}
                screenOptions={{
                    headerStyle: {backgroundColor: headerBg},
                    headerTintColor: theme.centerChannelColor,
                    headerTitleAlign: 'center',
                    headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                    headerBackTitleVisible: false,
                }}
            >
                <Stack.Screen
                    name={Screens.MY_CRM_CONTACTS}
                    component={MyCrmListScreen}
                    initialParams={initialRoute === Screens.MY_CRM_CONTACTS ? initialParams : undefined}
                    options={withRootBack('客户管理')}
                />
                <Stack.Screen name={Screens.MY_CRM_CONTACT_DETAIL} component={MyCrmContactDetailScreen} options={{title: '详情'}}/>
                <Stack.Screen name={Screens.MY_CRM_CONTACT_FORM} component={MyCrmContactFormScreen} options={{title: '添加'}}/>
                <Stack.Screen name={Screens.MY_CRM_PRODUCTS} component={MyProductsScreen} options={withRootBack('产品管理')}/>
                <Stack.Screen name={Screens.MY_CRM_PRODUCT_FORM} component={MyProductFormScreen} options={{title: '添加产品'}}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLES} component={MySamplesScreen} options={withRootBack('打样管理')}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLE_DETAIL} component={MySampleDetailScreen} options={{title: '打样详情'}}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLE_FORM} component={MySampleFormScreen} options={{title: '新建打样'}}/>
                <Stack.Screen name={Screens.MY_CRM_ORDERS} component={MyOrdersScreen} options={withRootBack('订单管理')}/>
                <Stack.Screen name={Screens.MY_CRM_ORDER_FORM} component={MyOrderFormScreen} options={{title: '新建订单'}}/>
                <Stack.Screen name={Screens.MY_CRM_LEDGER} component={MyLedgerScreen} options={withRootBack('流水账')}/>
                <Stack.Screen name={Screens.MY_CRM_LEDGER_FORM} component={MyLedgerFormScreen} options={{title: '记一笔'}}/>
            </Stack.Navigator>
        </NavigationContainer>
    );
}
