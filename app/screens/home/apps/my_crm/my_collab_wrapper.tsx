// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// Wrapper: prod_bot 聊天页下拉菜单进入的客户/产品/打样/订单页面
// （RNN 独立推栈，本地 NavigationContainer + 嵌套 Stack，
// 屏幕集合与 workspace_stack 的 my_crm 注册保持一致）

import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React from 'react';

import {Screens} from '@constants';
import {useTheme} from '@context/theme';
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
};

export default function MyCollabWrapper({initialRoute}: Props) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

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
                    headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                    headerBackTitleVisible: false,
                }}
            >
                <Stack.Screen name={Screens.MY_CRM_CONTACTS} component={MyCrmListScreen} options={{title: '客户管理'}}/>
                <Stack.Screen name={Screens.MY_CRM_CONTACT_DETAIL} component={MyCrmContactDetailScreen} options={{title: '详情'}}/>
                <Stack.Screen name={Screens.MY_CRM_CONTACT_FORM} component={MyCrmContactFormScreen} options={{title: '添加'}}/>
                <Stack.Screen name={Screens.MY_CRM_PRODUCTS} component={MyProductsScreen} options={{title: '产品管理'}}/>
                <Stack.Screen name={Screens.MY_CRM_PRODUCT_FORM} component={MyProductFormScreen} options={{title: '添加产品'}}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLES} component={MySamplesScreen} options={{title: '打样管理'}}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLE_DETAIL} component={MySampleDetailScreen} options={{title: '打样详情'}}/>
                <Stack.Screen name={Screens.MY_CRM_SAMPLE_FORM} component={MySampleFormScreen} options={{title: '新建打样'}}/>
                <Stack.Screen name={Screens.MY_CRM_ORDERS} component={MyOrdersScreen} options={{title: '订单管理'}}/>
                <Stack.Screen name={Screens.MY_CRM_ORDER_FORM} component={MyOrderFormScreen} options={{title: '新建订单'}}/>
                <Stack.Screen name={Screens.MY_CRM_LEDGER} component={MyLedgerScreen} options={{title: '流水账'}}/>
                <Stack.Screen name={Screens.MY_CRM_LEDGER_FORM} component={MyLedgerFormScreen} options={{title: '记一笔'}}/>
            </Stack.Navigator>
        </NavigationContainer>
    );
}
