// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {useIsFocused} from '@react-navigation/native';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Freeze} from 'react-freeze';
import {Alert} from 'react-native';
import {useIntl} from 'react-intl';
import {ScrollView, Text, TouchableOpacity, View} from 'react-native';
import {type Edge, SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';

import {logout} from '@actions/remote/session';
import QrcodeSvg from '@assets/images/svgs/qrcode.svg';
import CompassIcon from '@components/compass_icon';
import ProfilePicture from '@components/profile_picture';
import {Screens} from '@constants';
import {useServerDisplayName, useServerUrl} from '@context/server';
import {useTheme} from '@context/theme';
import {usePreventDoubleTap} from '@hooks/utils';
import {alertServerLogout} from '@utils/server';
import {goToScreen} from '@screens/navigation';
import {checkErpSuppliers, getDashboardAccess} from '../apps/api';
import {changeOpacity, getChatListBackdropColor, makeStyleSheetFromTheme} from '@utils/theme';
import {useDefaultHeaderHeight} from '@hooks/header';
import {typography} from '@utils/typography';
import {formatFullName} from '@utils/display_name';
import {useUserLocale} from '@context/user_locale';
import {getCurrentTeamId, getCurrentUserId} from '@queries/servers/system';
import DatabaseManager from '@database/manager';
import {ClientError} from '@client/rest/error';

import type UserModel from '@typings/database/models/servers/user';

const edges: Edge[] = ['bottom', 'left', 'right'];

type Props = {
    currentUser?: UserModel;
};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    flex: {
        flex: 1,
    },
    navBar: {
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.sidebarBg,
    },
    navTitle: {
        color: theme.sidebarHeaderTextColor,
        ...typography('Heading', 200, 'SemiBold'),
    },
    scrollContent: {
        flexGrow: 1,
    },
    profileSection: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 20,
    },
    profileInfo: {
        flex: 1,
        marginLeft: 14,
        minWidth: 0,
    },
    nickname: {
        ...typography('Heading', 400, 'SemiBold'),
        color: theme.centerChannelColor,
    },
    externalCardIconCircle: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        borderRadius: 20,
    },
    section: {
        marginTop: 12,
        marginHorizontal: 16,
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        overflow: 'hidden',
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        paddingHorizontal: 16,
    },
    menuIcon: {
        marginRight: 14,
    },
    menuLabel: {
        flex: 1,
        ...typography('Body', 200),
        color: theme.centerChannelColor,
    },
    menuChevron: {
        color: changeOpacity(theme.centerChannelColor, 0.32),
    },
    divider: {
        height: 0.5,
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.08),
        marginLeft: 56,
    },
    logoutLabel: {
        color: theme.dndIndicator,
    },
}));

const MeScreen = ({currentUser}: Props) => {
    const theme = useTheme();
    const intl = useIntl();
    const insets = useSafeAreaInsets();
    const headerHeight = useDefaultHeaderHeight();
    const serverUrl = useServerUrl();
    const serverDisplayName = useServerDisplayName();
    const locale = useUserLocale();
    const isFocused = useIsFocused();
    const styles = getStyleSheet(theme);
    const [hasSuppliers, setHasSuppliers] = useState(false);
    const [isErpTeam, setIsErpTeam] = useState(false);

    useEffect(() => {
        if (serverUrl) {
            checkErpSuppliers(serverUrl).then(setHasSuppliers).catch(() => setHasSuppliers(false));
            // ERP 团队不显示供应商条目
            const checkErpTeam = async () => {
                try {
                    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
                    const teamId = await getCurrentTeamId(database);
                    const access = await getDashboardAccess(serverUrl, teamId || undefined);
                    // 统一 DM 后 collab 团队的 erp_address 存的是 collab 站点凭证（非空），
                    // 不能再单看 erp_address 判 ERP：优先 is_erp_synced_team，降级才看
                    // erp_address && !is_collab（与插件 dashboard_access 同口径）
                    setIsErpTeam(access?.is_erp_synced_team ??
                        (Boolean(access?.erp_address) && !access?.is_collab) ?? false);
                } catch { setIsErpTeam(false); }
            };
            checkErpTeam();
        }
    }, [serverUrl]);

    const fullName = useMemo(() => {
        if (!currentUser) {
            return '';
        }
        return formatFullName(locale, currentUser.lastName ?? '', currentUser.firstName ?? '');
    }, [currentUser, locale]);

    const displayName = useMemo(() => {
        if (!currentUser) {
            return '';
        }
        const nick = currentUser.nickname?.trim();
        return nick || fullName || currentUser.username || '';
    }, [currentUser, fullName]);

    const openEditProfile = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'me.my_profile', defaultMessage: 'My Profile'});
        goToScreen(Screens.EDIT_PROFILE, title, {});
    }, [intl]));

    const openExternalCard = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'external_profile_card.title', defaultMessage: 'External Profile Card'});
        goToScreen(Screens.EXTERNAL_PROFILE_CARD, title, {});
    }, [intl]));

    const openSettings = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'mobile.screen.settings', defaultMessage: 'Settings'});
        goToScreen(Screens.SETTINGS, title, {});
    }, [intl]));

    const openAbout = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'settings.about', defaultMessage: 'About'});
        goToScreen(Screens.ABOUT, title);
    }, [intl]));

    const openContacts = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'me.contacts', defaultMessage: '通讯录'});
        goToScreen(Screens.CONTACTS, title);
    }, [intl]));

    const openSuppliers = usePreventDoubleTap(useCallback(() => {
        const title = intl.formatMessage({id: 'me.my_suppliers', defaultMessage: '供应商'});
        goToScreen(Screens.MY_SUPPLIERS, title, {});
    }, [intl]));

    const handleLogout = usePreventDoubleTap(useCallback(() => {
        alertServerLogout(serverDisplayName, () => logout(serverUrl, intl), intl);
    }, [intl, serverDisplayName, serverUrl]));

    const handleDeleteAccount = usePreventDoubleTap(useCallback(async () => {
        Alert.alert(
            intl.formatMessage({
                id: 'me.delete_account.title',
                defaultMessage: '注销账号',
            }),
            intl.formatMessage({
                id: 'me.delete_account.message',
                defaultMessage: '注销后，您的所有数据将被永久删除且无法恢复。确定要注销账号吗？',
            }),
            [
                {
                    text: intl.formatMessage({
                        id: 'me.delete_account.cancel',
                        defaultMessage: '取消',
                    }),
                    style: 'cancel',
                },
                {
                    text: intl.formatMessage({
                        id: 'me.delete_account.confirm',
                        defaultMessage: '确定注销',
                    }),
                    style: 'destructive',
                    onPress: () => {
                        // 注销成功后退出登录（与退出登录行为一致）
                        logout(serverUrl, intl);
                    },
                },
            ],
        );
    }, [intl, serverUrl]));

    return (
        <Freeze freeze={!isFocused}>
            <SafeAreaView
                edges={edges}
                style={[styles.flex, {backgroundColor: getChatListBackdropColor(theme)}]}
                testID='me.screen'
            >
                <View style={{height: headerHeight, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8, backgroundColor: getChatListBackdropColor(theme)}}>
                    <Text style={{color: theme.centerChannelColor, fontSize: 17, fontWeight: '600'}}>
                        {intl.formatMessage({id: 'tab_bar.me.label', defaultMessage: '我的'})}
                    </Text>
                </View>
                <ScrollView
                    style={styles.flex}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    <View style={[styles.profileSection, {backgroundColor: theme.centerChannelBg}]}>
                        {currentUser && (
                            <ProfilePicture
                                author={currentUser}
                                size={32}
                                showStatus={false}
                                borderRadius={4}
                            />
                        )}
                        <View style={styles.profileInfo}>
                            <Text
                                numberOfLines={1}
                                style={styles.nickname}
                                testID='me.nickname'
                            >
                                {displayName}
                            </Text>
                        </View>
                        <TouchableOpacity
                            onPress={openExternalCard}
                            activeOpacity={0.7}
                            testID='me.external_card'
                        >
                            <View style={styles.externalCardIconCircle}>
                                <QrcodeSvg
                                    width={22}
                                    height={22}
                                    color={theme.centerChannelColor}
                                />
                            </View>
                        </TouchableOpacity>
                    </View>

                    <View style={styles.section}>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={openEditProfile}
                            activeOpacity={0.7}
                            testID='me.edit_profile'
                        >
                            <CompassIcon
                                name='account-outline'
                                size={24}
                                color={theme.centerChannelColor}
                                style={styles.menuIcon}
                            />
                            <Text style={styles.menuLabel}>
                                {intl.formatMessage({id: 'me.my_profile', defaultMessage: 'My Profile'})}
                            </Text>
                            <CompassIcon
                                name='chevron-right'
                                size={20}
                                style={styles.menuChevron}
                            />
                        </TouchableOpacity>
                        <View style={styles.divider}/>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={openSettings}
                            activeOpacity={0.7}
                            testID='me.settings'
                        >
                            <CompassIcon
                                name='settings-outline'
                                size={24}
                                color={theme.centerChannelColor}
                                style={styles.menuIcon}
                            />
                            <Text style={styles.menuLabel}>
                                {intl.formatMessage({id: 'account.settings', defaultMessage: 'Settings'})}
                            </Text>
                            <CompassIcon
                                name='chevron-right'
                                size={20}
                                style={styles.menuChevron}
                            />
                        </TouchableOpacity>
                        <View style={styles.divider}/>
                        <View style={styles.divider}/>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={openContacts}
                            activeOpacity={0.7}
                            testID='me.contacts'
                        >
                            <CompassIcon
                                name='account-multiple-outline'
                                size={24}
                                color={theme.centerChannelColor}
                                style={styles.menuIcon}
                            />
                            <Text style={styles.menuLabel}>
                                {intl.formatMessage({id: 'me.contacts', defaultMessage: '通讯录'})}
                            </Text>
                            <CompassIcon
                                name='chevron-right'
                                size={20}
                                style={styles.menuChevron}
                            />
                        </TouchableOpacity>
                        {hasSuppliers && !isErpTeam && (
                        <>
                            <View style={styles.divider}/>
                            <TouchableOpacity
                                style={styles.menuItem}
                                onPress={openSuppliers}
                                activeOpacity={0.7}
                                testID='me.suppliers'
                            >
                                <CompassIcon
                                    name='account-multiple-outline'
                                    size={24}
                                    color={theme.centerChannelColor}
                                    style={styles.menuIcon}
                                />
                                <Text style={styles.menuLabel}>
                                    {intl.formatMessage({id: 'me.my_suppliers', defaultMessage: '供应商'})}
                                </Text>
                                <CompassIcon
                                    name='chevron-right'
                                    size={20}
                                    style={styles.menuChevron}
                                />
                            </TouchableOpacity>
                        </>
                    )}
                        <View style={styles.divider}/>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={openAbout}
                            activeOpacity={0.7}
                            testID='me.about'
                        >
                            <CompassIcon
                                name='information-outline'
                                size={24}
                                color={theme.centerChannelColor}
                                style={styles.menuIcon}
                            />
                            <Text style={styles.menuLabel}>
                                {intl.formatMessage({id: 'settings.about', defaultMessage: 'About'})}
                            </Text>
                            <CompassIcon
                                name='chevron-right'
                                size={20}
                                style={styles.menuChevron}
                            />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.section}>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={handleLogout}
                            activeOpacity={0.7}
                            testID='me.logout'
                        >
                            <CompassIcon
                                name='exit-to-app'
                                size={24}
                                color={theme.dndIndicator}
                                style={styles.menuIcon}
                            />
                            <Text style={[styles.menuLabel, styles.logoutLabel]}>
                                {intl.formatMessage({id: 'account.logout', defaultMessage: 'Log out'})}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.menuItem}
                            onPress={handleDeleteAccount}
                            activeOpacity={0.7}
                            testID='me.delete_account'
                        >
                            <CompassIcon
                                name='exit-to-app'
                                size={24}
                                color={theme.dndIndicator}
                                style={styles.menuIcon}
                            />
                            <Text style={[styles.menuLabel, {color: theme.dndIndicator}]}>
                                {intl.formatMessage({id: 'me.delete_account', defaultMessage: '注销账号'})}
                            </Text>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </SafeAreaView>
        </Freeze>
    );
};

export default MeScreen;
