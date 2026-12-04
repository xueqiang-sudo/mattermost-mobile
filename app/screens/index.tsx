// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Provider as EMMProvider} from '@mattermost/react-native-emm';
import React, {type ComponentType} from 'react';
import {IntlProvider} from 'react-intl';
import {Platform} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {Navigation} from 'react-native-navigation';
import {SafeAreaProvider} from 'react-native-safe-area-context';

import {Screens} from '@constants';
import {withServerDatabase} from '@database/components';
import {getTranslations} from '@i18n';
import {loadPlaybooksScreen} from '@playbooks/screens';
import EphemeralStore from '@store/ephemeral_store';
import {logDebug} from '@utils/log';

const withGestures = (Screen: React.ComponentType) => {
    return function gestureHoc(props: any) {
        return (
            <GestureHandlerRootView style={{flex: 1}}>
                <Screen {...props}/>
            </GestureHandlerRootView>
        );
    };
};

const withIntl = (Screen: React.ComponentType) => {
    return function IntlEnabledComponent(props: any) {
        // 从全局 EphemeralStore 获取当前语言
        const locale = EphemeralStore.getCurrentLocale();
        logDebug('[withIntl] 使用语言:', locale);

        return (
            <IntlProvider
                locale={locale}
                messages={getTranslations(locale)}
            >
                <Screen {...props}/>
            </IntlProvider>
        );
    };
};

const withSafeAreaInsets = (Screen: React.ComponentType) => {
    return function SafeAreaInsets(props: any) {
        return (
            <SafeAreaProvider>
                <Screen {...props}/>
            </SafeAreaProvider>
        );
    };
};

const withManagedConfig = (Screen: React.ComponentType) => {
    return function EmmProvider(props: any) {
        return (
            <EMMProvider>
                <Screen {...props}/>
            </EMMProvider>
        );
    };
};

Navigation.setLazyComponentRegistrator((screenName) => {
    let screen: any|undefined;
    switch (screenName) {
        case Screens.ABOUT:
            screen = withServerDatabase(require('@screens/settings/about').default);
            break;
        case Screens.APP_UPDATE:
            screen = withIntl(withSafeAreaInsets(require('@screens/app_update').default));
            break;
        case Screens.ANNOUNCEMENT_LIST:
            screen = withServerDatabase(require('@screens/home/channel_list/company_announcements/announcement_list_screen').default);
            break;
        case Screens.ANNOUNCEMENT_DETAIL:
            screen = withServerDatabase(require('@screens/home/channel_list/company_announcements/announcement_detail_screen').default);
            break;
        case Screens.ANNOUNCEMENT_FORM:
            screen = withServerDatabase(require('@screens/home/channel_list/company_announcements/announcement_form_screen').default);
            break;
        case Screens.APPS_FORM:
            screen = withServerDatabase(require('@screens/apps_form').default);
            break;
        case Screens.CONTACTS:
            screen = withServerDatabase(require('@screens/home/contacts/contacts_wrapper').default);
            break;
        case Screens.CONTACTS_EXTERNAL:
            screen = withServerDatabase(require('@screens/home/contacts/external_contacts_wrapper').default);
            break;
        case Screens.WORKSPACE_TODOS:
            screen = withServerDatabase(require('@screens/home/workspace/todos_wrapper').default);
            break;
        case Screens.WORKSPACE_SCHEDULES:
            screen = withServerDatabase(require('@screens/home/workspace/schedules_wrapper').default);
            break;
        case Screens.WORKSPACE_BOT_CHAT:
            screen = withServerDatabase(require('@screens/home/workspace/bot_chat_screen').default);
            break;
        case Screens.WORKSPACE_NOTEBOOK:
            screen = withServerDatabase(require('@screens/home/apps/smart_notebook/smart_notebook_wrapper').default);
            break;
        case Screens.WORK_BRIEF:
            screen = withServerDatabase(require('@screens/home/workspace/work_brief_screen').default);
            break;
        case Screens.MY_SUPPLIERS:
            screen = withServerDatabase(require('@screens/home/apps/my_suppliers_wrapper').default);
            break;
        case Screens.ACCOUNT_MODAL:
            screen = withServerDatabase(require('@screens/account_modal').default);
            break;
        case Screens.BOTTOM_SHEET:
            screen = withServerDatabase(require('@screens/bottom_sheet').default);
            break;
        case Screens.BROWSE_CHANNELS:
            screen = withServerDatabase(require('@screens/browse_channels').default);
            break;
        case Screens.CHANNEL:
            screen = withServerDatabase(require('@screens/channel').default);
            break;
        case Screens.CHANNEL_BOOKMARK:
            screen = withServerDatabase(require('@screens/channel_bookmark').default);
            break;
        case Screens.CHANNEL_NOTIFICATION_PREFERENCES:
            screen = withServerDatabase(require('@screens/channel_notification_preferences').default);
            break;
        case Screens.CHANNEL_FILES:
            screen = withServerDatabase(require('@screens/channel_files').default);
            break;
        case Screens.CHANNEL_INFO:
            screen = withServerDatabase(require('@screens/channel_info').default);
            break;
        case Screens.CODE:
            screen = withServerDatabase(require('@screens/code').default);
            break;
        case Screens.CONVERT_GM_TO_CHANNEL:
            screen = withServerDatabase(require('@screens/convert_gm_to_channel').default);
            break;
        case Screens.CONTACTS_EMPLOYEE_LIST:
            screen = withServerDatabase(require('@screens/home/contacts/employee_list').default);
            break;
        case Screens.CONTACTS_DEPARTMENT_DETAIL:
            screen = withServerDatabase(require('@screens/home/contacts/department_detail').default);
            break;
        case Screens.CONTACTS_SEARCH:
            screen = withServerDatabase(require('@screens/home/contacts/contacts_search').default);
            break;
        case Screens.CONTACTS_DEPARTMENT_BROWSE_FROM_PROFILE:
            screen = withServerDatabase(require('@screens/home/contacts/department_browse_from_profile').default);
            break;
        case Screens.CONTACTS_EMPLOYEE_PROFILE:
            screen = withServerDatabase(require('@screens/home/contacts/employee_profile').default);
            break;
        case Screens.CONTACTS_EXTERNAL_ADD:
            screen = withServerDatabase(require('@screens/home/contacts/external_contacts_add').default);
            break;
        case Screens.CONTACTS_MANAGE:
            screen = withServerDatabase(require('@screens/home/contacts/contacts_manage').default);
            break;
        case Screens.CONSULTATION_PANEL:
            screen = withServerDatabase(require('@screens/consultation/consultation_panel').default);
            break;
        case Screens.AI_ASSISTANT_PANEL:
            screen = withServerDatabase(require('@screens/ai_assistant/ai_assistant_panel').default);
            break;
        case Screens.APPS_SMART_NOTEBOOK:
            screen = withServerDatabase(require('@screens/home/apps/smart_notebook/smart_notebook_screen').default);
            break;
        case Screens.SMART_NOTE_DETAIL:
            screen = withServerDatabase(require('@screens/home/apps/smart_notebook/smart_note_detail_screen').default);
            break;
        case Screens.QUICK_NOTE_DETAIL:
            screen = withServerDatabase(require('@screens/home/apps/smart_notebook/quick_note_detail_screen').default);
            break;
        case Screens.ENTITY_DETAIL:
            screen = withServerDatabase(require('@screens/home/apps/smart_notebook/entity_detail_screen').default);
            break;
        case Screens.ROLE_LIST:
            screen = withServerDatabase(require('@screens/role_management/role_list').default);
            break;
        case Screens.ROLE_DETAIL:
            screen = withServerDatabase(require('@screens/role_management/role_detail').default);
            break;
        case Screens.APPS_BROWSER:
            screen = withServerDatabase(require('@screens/apps_browser/apps_browser').default);
            break;
        case Screens.CUSTOM_CATEGORIES:
            screen = withServerDatabase(require('@screens/custom_categories/custom_categories').default);
            break;
        case Screens.CONTACTS_BATCH_MOVE_MEMBERS:
            screen = withServerDatabase(require('@screens/home/contacts/batch_move_members').default);
            break;
        case Screens.INTERNAL_MEMBER_ADD:
            screen = withIntl(withServerDatabase(require('@screens/home/contacts/internal_member_add').default));
            break;
        case Screens.TRANSFER_OWNERSHIP:
            screen = withServerDatabase(require('@screens/transfer_ownership').default);
            break;
        case Screens.TEAM_MANAGER:
            screen = withServerDatabase(require('@screens/team_manager').default);
            break;
        case Screens.CREATE_OR_EDIT_CHANNEL:
            screen = withServerDatabase(require('@screens/create_or_edit_channel').default);
            break;
        case Screens.CREATE_CATEGORY:
            screen = withServerDatabase(require('@screens/create_category').default);
            break;
        case Screens.CATEGORY_CHANNEL_PICKER:
            screen = withServerDatabase(require('@screens/category_channel_picker').default);
            break;
        case Screens.CHANNEL_CATEGORY_MENU:
            screen = withServerDatabase(require('@screens/channel_category_menu').default);
            break;
        case Screens.COMPONENT_LIBRARY:
            screen = withServerDatabase(require('@screens/component_library').default);
            break;
        case Screens.CUSTOM_STATUS:
            screen = withServerDatabase(require('@screens/custom_status').default);
            break;
        case Screens.CUSTOM_STATUS_CLEAR_AFTER:
            screen = withServerDatabase(require('@screens/custom_status_clear_after').default);
            break;
        case Screens.CREATE_DIRECT_MESSAGE:
            screen = withServerDatabase(require('@screens/create_direct_message').default);
            break;
        case Screens.CHANNEL_ADD_MEMBERS:
            screen = withServerDatabase(require('@screens/channel_add_members').default);
            break;
        case Screens.CHANNEL_MEMBERS_LIST:
            screen = withServerDatabase(require('@screens/channel_info/shared/channel_members_list').default);
            break;
        case Screens.DRAFT_SCHEDULED_POST_OPTIONS:
            screen = withServerDatabase(require('@screens/draft_scheduled_post_options').default);
            break;
        case Screens.EDIT_POST:
            screen = withServerDatabase(require('@screens/edit_post').default);
            break;
        case Screens.EDIT_CHANNEL_ANNOUNCEMENT:
            screen = withServerDatabase(require('@screens/edit_channel_announcement').default);
            break;
        case Screens.EDIT_GROUP_NICKNAME:
            screen = withServerDatabase(require('@screens/edit_group_nickname').default);
            break;
        case Screens.EDIT_GROUP_NAME:
            screen = withServerDatabase(require('@screens/edit_group_name').default);
            break;
        case Screens.REMOVE_MEMBERS:
            screen = withServerDatabase(require('@screens/remove_members').default);
            break;
        case Screens.SEARCH_CHAT_HISTORY:
            screen = withServerDatabase(require('@screens/search_chat_history').default);
            break;
        case Screens.EDIT_PROFILE:
            screen = withServerDatabase(require('@screens/edit_profile').default);
            break;
        case Screens.EMOJI_PICKER:
            screen = withServerDatabase(require('@screens/emoji_picker').default);
            break;
        case Screens.EXTERNAL_PROFILE_CARD:
            screen = withServerDatabase(require('@screens/external_profile_card').default);
            break;

        // case Screens.EXTERNAL_PROFILE_CARD_EDIT:
        //     screen = withServerDatabase(require('@screens/external_profile_card/edit').default);
        //     break;
        case Screens.EXTERNAL_PROFILE_CARD_EXTERNAL_INFO:
            screen = withServerDatabase(require('@screens/external_profile_card/external_info').default);
            break;
        case Screens.EXTERNAL_PROFILE_CARD_STYLE:
            screen = withServerDatabase(require('@screens/external_profile_card/style').default);
            break;
        case Screens.FIND_CHANNELS:
            screen = withServerDatabase(require('@screens/find_channels').default);
            break;
        case Screens.SEARCH:
            screen = withServerDatabase(require('@screens/search').default);
            break;
        case Screens.FILE_PICKER:
            screen = withServerDatabase(require('@screens/file_picker/file_picker').default);
            break;
        case Screens.CLOUD_DRIVE_PICKER:
            screen = withServerDatabase(require('@screens/cloud_drive_picker/cloud_drive_picker').default);
            break;
        case Screens.JOINED_CHANNELS_AND_GROUPS:
            screen = withServerDatabase(require('@screens/joined_channels_and_groups').default);
            break;
        case Screens.FORGOT_PASSWORD:
            screen = withIntl(require('@screens/forgot_password').default);
            break;
        case Screens.FORWARD_MESSAGE:
            screen = withServerDatabase(require('@screens/forward_message').default);
            break;
        case Screens.GALLERY:
            screen = withServerDatabase(require('@screens/gallery').default);
            break;
        case Screens.MEDIA_VIEWER:
            screen = withIntl(require('@components/media_viewer').default);
            break;
        case Screens.GENERIC_OVERLAY:
            screen = withServerDatabase(require('@screens/overlay').default);
            break;
        case Screens.GLOBAL_DRAFTS:
            screen = withServerDatabase(require('@screens/global_drafts').default);
            break;
        case Screens.INTERACTIVE_DIALOG:
            screen = withServerDatabase(require('@screens/interactive_dialog').default);
            break;
        case Screens.INTEGRATION_SELECTOR:
            screen = withServerDatabase(require('@screens/integration_selector').default);
            break;
        case Screens.INVITE:
            screen = withServerDatabase(require('@screens/invite').default);
            break;
        case Screens.IN_APP_NOTIFICATION: {
            const notificationScreen = require('@screens/in_app_notification').default;
            Navigation.registerComponent(Screens.IN_APP_NOTIFICATION, () =>
                Platform.select({
                    default: notificationScreen,
                    ios: withSafeAreaInsets(notificationScreen),
                }),
            );
            return;
        }
        case Screens.JOIN_TEAM:
            screen = withServerDatabase(require('@screens/join_team').default);
            break;
        case Screens.CREATE_TEAM:
            screen = withServerDatabase(require('@screens/select_team/create_team').default);
            break;
        case Screens.JOIN_TEAM_QR:
            screen = withServerDatabase(require('@screens/select_team/join_team_qr').default);
            break;
        case Screens.INVITE_USER_JOIN_TEAM:
            screen = withServerDatabase(require('@screens/invite_user_join_team').default);
            break;
        case Screens.ADD_USER_TO_FRIENDS:
            screen = withServerDatabase(require('@screens/add_user_to_friends').default);
            break;
        case Screens.LATEX:
            screen = withServerDatabase(require('@screens/latex').default);
            break;
        case Screens.LOGIN:
            screen = withIntl(require('@screens/login').default);
            break;
        case Screens.LOGIN_ABOUT:
            screen = withIntl(require('@screens/login_about').default);
            break;
        case Screens.INVITE_LINK:
            screen = withIntl(require('@screens/invite_link').default);
            break;
        case Screens.MANAGE_CHANNEL_MEMBERS:
            screen = withServerDatabase(require('@screens/manage_channel_members').default);
            break;
        case Screens.MANAGE_RESTRICTED_VIEWS:
            screen = withServerDatabase(require('@screens/manage_restricted_views').default);
            break;
        case Screens.MFA:
            screen = withIntl(require('@screens/mfa').default);
            break;
        case Screens.SELECT_TEAM:
            screen = withServerDatabase(require('@screens/select_team').default);
            break;
        case Screens.DEBUG:
            screen = require('@screens/debug/debug_screen').default;
            break;
        case Screens.PDF_VIEWER:
            screen = withServerDatabase(require('@screens/pdf_viewer').default);
            break;
        case Screens.TEXT_VIEWER:
            screen = withServerDatabase(require('@screens/text_viewer').default);
            break;
        case Screens.UNIFIED_FILE_VIEWER:
            screen = withServerDatabase(require('@screens/unified_file_viewer').default);
            break;
        case Screens.PERMALINK:
            screen = withServerDatabase(require('@screens/permalink').default);
            break;
        case Screens.PINNED_MESSAGES:
            screen = withServerDatabase(require('@screens/pinned_messages').default);
            break;
        case Screens.POST_OPTIONS:
            screen = withServerDatabase(require('@screens/post_options').default);
            break;
        case Screens.POST_PRIORITY_PICKER:
            screen = withServerDatabase(require('@screens/post_priority_picker').default);
            break;
        case Screens.QR_SCANNER:
            screen = withIntl(require('@screens/qr_scanner').default);
            break;
        case Screens.DRAFT_VIDEO_RECORDER:
            screen = withIntl(require('@screens/draft_video_recorder').default);
            break;
        case Screens.REACTIONS:
            screen = withServerDatabase(require('@screens/reactions').default);
            break;
        case Screens.REPORT_PROBLEM:
            screen = withServerDatabase(require('@screens/report_a_problem').default);
            break;
        case Screens.RESCHEDULE_DRAFT:
            screen = withServerDatabase(require('@screens/reschedule_draft').default);
            break;
        case Screens.REVIEW_APP:
            screen = withServerDatabase(require('@screens/review_app').default);
            break;
        case Screens.SETTINGS:
            screen = withServerDatabase(require('@screens/settings').default);
            break;
        case Screens.SETTINGS_ADVANCED:
            screen = withServerDatabase(require('@screens/settings/advanced').default);
            break;
        case Screens.SETTINGS_DISPLAY:
            screen = withServerDatabase(require('@screens/settings/display').default);
            break;
        case Screens.SETTINGS_DISPLAY_CLOCK:
            screen = withServerDatabase(require('@screens/settings/display_clock').default);
            break;
        case Screens.SETTINGS_DISPLAY_THEME:
            screen = withServerDatabase(require('@screens/settings/display_theme').default);
            break;
        case Screens.SETTINGS_DISPLAY_TIMEZONE:
            screen = withServerDatabase(require('@screens/settings/display_timezone').default);
            break;
        case Screens.SETTINGS_DISPLAY_TIMEZONE_SELECT:
            screen = withServerDatabase(require('@screens/settings/display_timezone_select').default);
            break;
        case Screens.SETTINGS_DISPLAY_LANGUAGE:
            screen = withServerDatabase(require('@screens/settings/display_language').default);
            break;
        case Screens.SETTINGS_NOTIFICATION:
            screen = withServerDatabase(require('@screens/settings/notifications').default);
            break;
        case Screens.SETTINGS_NOTIFICATION_AUTO_RESPONDER:
            screen = withServerDatabase(require('@screens/settings/notification_auto_responder').default);
            break;
        case Screens.SETTINGS_NOTIFICATION_EMAIL:
            screen = withServerDatabase(require('@screens/settings/notification_email').default);
            break;
        case Screens.SETTINGS_NOTIFICATION_MENTION:
            screen = withServerDatabase(require('@screens/settings/notification_mention').default);
            break;
        case Screens.SETTINGS_NOTIFICATION_PUSH:
            screen = withServerDatabase(require('@screens/settings/notification_push').default);
            break;
        case Screens.SETTINGS_NOTIFICATION_CALL:
            screen = withServerDatabase(require('@screens/settings/notification_call').default);
            break;
        case Screens.MANAGE_ENTERPRISE:
            screen = withServerDatabase(require('@screens/manage_enterprise').default);
            break;
        case Screens.MANAGE_ENTERPRISE_DETAIL:
            screen = withServerDatabase(require('@screens/manage_enterprise/detail').default);
            break;
        case Screens.SHARE_FEEDBACK:
            screen = withServerDatabase(require('@screens/share_feedback').default);
            break;
        case Screens.SNACK_BAR: {
            const snackBarScreen = withServerDatabase(require('@screens/snack_bar').default);
            Navigation.registerComponent(Screens.SNACK_BAR, () =>
                Platform.select({
                    default: snackBarScreen,
                    ios: withSafeAreaInsets(snackBarScreen) as ComponentType,
                }),
            );
            break;
        }
        case Screens.SSO:
            screen = withIntl(require('@screens/sso').default);
            break;
        case Screens.STARTUP_LOADING:
            screen = withIntl(require('@screens/startup_loading').default);
            break;
        case Screens.TABLE:
            screen = withServerDatabase(require('@screens/table').default);
            break;
        case Screens.TEAM_SELECTOR_LIST:
            screen = withServerDatabase(require('@screens/convert_gm_to_channel/team_selector_list').default);
            break;
        case Screens.TERMS_OF_SERVICE:
            screen = withServerDatabase(require('@screens/terms_of_service').default);
            break;
        case Screens.LAUNCH_AGREEMENT:
            screen = withIntl(require('@screens/launch_agreement').default);
            break;
        case Screens.WEB_VIEW:
            screen = withIntl(require('@screens/web_view').default);
            break;
        case Screens.USER_PROFILE:
            screen = withServerDatabase(require('@screens/user_profile').default);
            break;
        case Screens.CALL:
            screen = withServerDatabase(require('@calls/screens/call_screen').default);
            break;
        case Screens.CALL_PARTICIPANTS:
            screen = withServerDatabase(require('@calls/screens/participants_list').default);
            break;
        case Screens.CALL_HOST_CONTROLS:
            screen = withServerDatabase(require('@calls/screens/host_controls').default);
            break;
        case Screens.SCHEDULED_POST_OPTIONS:
            screen = withServerDatabase(require('@screens/scheduled_post_options').default);
            break;
        case Screens.APPS_WEBVIEW:
            screen = withServerDatabase(require('@screens/home/apps/app_webview').default);
            break;
        case Screens.NOTE_DETAIL:
            screen = withIntl(withServerDatabase(require('@screens/home/apps/notebook/note_detail_screen').default));
            break;
        case Screens.NOTE_ADD:
            screen = withIntl(withServerDatabase(require('@screens/home/apps/notebook/note_add_screen').default));
            break;
        case Screens.KB_DETAIL:
            screen = withIntl(withServerDatabase(require('@screens/home/apps/knowledge_base/kb_detail_screen').default));
            break;
        case Screens.KB_ADD:
            screen = withIntl(withServerDatabase(require('@screens/home/apps/knowledge_base/kb_add_screen').default));
            break;
        case Screens.KB_EDIT:
            screen = withIntl(withServerDatabase(require('@screens/home/apps/knowledge_base/kb_edit_screen').default));
            break;
        case Screens.TMP_DEV_TEST:
            screen = withIntl(require('@screens/tmp_dev_test').default);
            break;
        case Screens.DEBUG_PANEL:
            if (__DEBUG_PANEL__) {
                screen = require('@screens/with_debug_panel').default;
            }
            break;
    }

    if (!screen) {
        screen = loadPlaybooksScreen(screenName);
    }

    if (!screen) {
        logDebug(`Screen not found: ${screenName}`);
    }

    if (screen) {
        const wrappedScreen = screenName === Screens.DEBUG_PANEL ?
            withGestures(withManagedConfig(screen)) :
            withGestures(withSafeAreaInsets(withManagedConfig(screen)));

        Navigation.registerComponent(screenName, () => wrappedScreen);
    }
});

export function registerScreens() {
    const homeScreen = require('@screens/home').default;

    Navigation.registerComponent(Screens.HOME, () => withGestures(withSafeAreaInsets(withServerDatabase(withManagedConfig(homeScreen)))));
}
