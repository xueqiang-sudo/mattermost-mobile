// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import {createStackNavigator, type StackNavigationProp} from '@react-navigation/stack';
import React, {createContext, useContext, useState, useCallback, useRef} from 'react';

import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import ContactsScreen from './contacts';
import ContactsSearchScreen from './contacts_search';
import {type ContactsStackParamList} from './contacts_stack_param_list';
import ContactsDepartmentAddMembersScreen from './department_add_members';
import ContactsDepartmentDetail from './department_detail';
import ExternalContactsScreen from './external_contacts';
import ContactsExternalAddScreen from './external_contacts_add';
import ContactsInternalMemberAddScreen from './internal_member_add';

import type TeamModel from '@typings/database/models/servers/team';
import type UserModel from '@typings/database/models/servers/user';

const Stack = createStackNavigator<ContactsStackParamList>();

/** 通讯录 Tab 所在 RNN Home 的 componentId；关管理弹窗等会触发 Home 的 componentWillAppear */
export const ContactsRnnHomeComponentIdContext = createContext<string | undefined>(undefined);

type ContactsStackProps = {
    currentUser?: UserModel;
    currentTeam?: TeamModel;
    isEnterpriseManager: boolean;
    rnnHomeComponentId?: string;
};

function DepartmentDetailWrapper({currentUserId}: {currentUserId?: string}) {
    const rnnHomeComponentId = useContext(ContactsRnnHomeComponentIdContext);
    const route = useRoute<RouteProp<ContactsStackParamList, typeof Screens.CONTACTS_DEPARTMENT_DETAIL>>();
    const navigation = useNavigation<StackNavigationProp<ContactsStackParamList, typeof Screens.CONTACTS_DEPARTMENT_DETAIL>>();
    const params = route.params;
    const [refreshKey, setRefreshKey] = useState(0);
    const isFirstFocus = useRef(true);

    // 监听页面聚焦事件，添加成员返回后刷新数据
    useFocusEffect(
        useCallback(() => {
            // 第一次聚焦时不刷新（初始加载）
            if (isFirstFocus.current) {
                isFirstFocus.current = false;
                return;
            }
            // 后续聚焦时刷新数据（从添加成员页面返回）
            setRefreshKey((prev) => prev + 1);
        }, []),
    );

    if (!params) {
        return null;
    }
    const goBack = navigation.goBack.bind(navigation);
    return (
        <ContactsDepartmentDetail
            key={refreshKey}
            componentId={Screens.CONTACTS_DEPARTMENT_DETAIL}
            rnnHomeComponentId={rnnHomeComponentId}
            departmentId={params.departmentId}
            departmentName={params.departmentName}
            breadcrumb={params.breadcrumb}
            companyId={params.companyId}
            companyName={params.companyName}
            isStackScreen={true}
            managerIds={params.managerIds}
            ownerId={params.ownerId}
            currentUserId={params.currentUserId ?? currentUserId}
            initialManageMode={params.initialManageMode}
            onBack={goBack}
            onNavigateToDepartment={(nextParams) => {
                navigation.push(Screens.CONTACTS_DEPARTMENT_DETAIL, {
                    ...nextParams,
                    managerIds: nextParams.managerIds ?? params.managerIds,
                    ownerId: nextParams.ownerId ?? params.ownerId,
                    currentUserId: nextParams.currentUserId ?? params.currentUserId ?? currentUserId,
                    initialManageMode: nextParams.initialManageMode,
                });
            }}
            onAddMember={() => {
                navigation.push(Screens.DEPARTMENT_ADD_MEMBERS, {
                    companyId: params.companyId,
                    companyName: params.companyName,
                    targetDepartmentId: params.departmentId,
                    targetDepartmentName: params.departmentName,
                });
            }}
            onBreadcrumbPress={(toDismiss) => {
                if (toDismiss <= 0) {
                    return;
                }
                for (let i = 0; i < toDismiss; i++) {
                    navigation.goBack();
                }
            }}
        />
    );
}

function ContactsSearchWrapper({currentUserId}: {currentUserId?: string}) {
    const route = useRoute<RouteProp<ContactsStackParamList, typeof Screens.CONTACTS_SEARCH>>();
    const navigation = useNavigation<StackNavigationProp<ContactsStackParamList, typeof Screens.CONTACTS_SEARCH>>();
    const params = route.params;
    if (!params) {
        return null;
    }
    return (
        <ContactsSearchScreen
            componentId={Screens.CONTACTS_SEARCH}
            companyId={params.companyId}
            companyName={params.companyName}
            departmentId={params.departmentId}
            departmentName={params.departmentName}
            departmentBreadcrumb={params.departmentBreadcrumb}
            currentUserId={params.currentUserId ?? currentUserId}
            onBack={() => navigation.goBack()}
        />
    );
}

function InternalMemberAddWrapper() {
    const route = useRoute<RouteProp<ContactsStackParamList, typeof Screens.INTERNAL_MEMBER_ADD>>();
    const navigation = useNavigation<StackNavigationProp<ContactsStackParamList, typeof Screens.INTERNAL_MEMBER_ADD>>();
    const params = route.params;
    if (!params) {
        return null;
    }
    return (
        <ContactsInternalMemberAddScreen
            ownerId={params.ownerId}
            companyId={params.companyId}
            companyName={params.companyName}
            onBack={() => navigation.goBack()}
        />
    );
}

function DepartmentAddMembersWrapper() {
    const route = useRoute<RouteProp<ContactsStackParamList, typeof Screens.DEPARTMENT_ADD_MEMBERS>>();
    const navigation = useNavigation<StackNavigationProp<ContactsStackParamList, typeof Screens.DEPARTMENT_ADD_MEMBERS>>();
    const params = route.params;
    if (!params) {
        return null;
    }
    return (
        <ContactsDepartmentAddMembersScreen
            companyId={params.companyId}
            companyName={params.companyName}
            targetDepartmentId={params.targetDepartmentId}
            targetDepartmentName={params.targetDepartmentName}
            onBack={() => navigation.goBack()}
            onSuccess={() => navigation.goBack()}
        />
    );
}

export function ContactsStack({currentUser, currentTeam, isEnterpriseManager, rnnHomeComponentId}: ContactsStackProps) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    return (
        <ContactsRnnHomeComponentIdContext.Provider value={rnnHomeComponentId}>
            <Stack.Navigator
                screenOptions={{
                    headerShown: false,
                    headerStyle: {backgroundColor: headerBg},
                    headerTintColor: theme.centerChannelColor,
                    headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                    headerBackTitleVisible: false,
                }}
                initialRouteName={Screens.CONTACTS}
            >
                <Stack.Screen name={Screens.CONTACTS} options={{title: '通讯录'}}>
                    {() => (
                        <ContactsScreen
                            currentUser={currentUser}
                            currentTeam={currentTeam}
                            isEnterpriseManager={isEnterpriseManager}
                            rnnHomeComponentId={rnnHomeComponentId}
                        />
                    )}
                </Stack.Screen>
                <Stack.Screen name={Screens.CONTACTS_DEPARTMENT_DETAIL} options={{headerShown: false}}>
                    {() => <DepartmentDetailWrapper currentUserId={currentUser?.id}/>}
                </Stack.Screen>
                <Stack.Screen name={Screens.CONTACTS_SEARCH} options={{headerShown: false}}>
                    {() => <ContactsSearchWrapper currentUserId={currentUser?.id}/>}
                </Stack.Screen>
                <Stack.Screen name={Screens.CONTACTS_EXTERNAL} options={{headerShown: false}}>
                    {() => (
                        <ExternalContactsScreen
                            currentUser={currentUser}
                            currentTeam={currentTeam}
                        />
                    )}
                </Stack.Screen>
                <Stack.Screen name={Screens.CONTACTS_EXTERNAL_ADD} component={ContactsExternalAddScreen} options={{headerShown: false}}/>
                <Stack.Screen name={Screens.INTERNAL_MEMBER_ADD} options={{headerShown: false}}>
                    {() => <InternalMemberAddWrapper/>}
                </Stack.Screen>
                <Stack.Screen name={Screens.DEPARTMENT_ADD_MEMBERS} options={{headerShown: false}}>
                    {() => <DepartmentAddMembersWrapper/>}
                </Stack.Screen>
            </Stack.Navigator>
        </ContactsRnnHomeComponentIdContext.Provider>
    );
}
