// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import PLAYBOOKS_SCREENS from '@playbooks/constants/screens';

export const ABOUT = 'About';
export const ACCOUNT = 'Account';
export const ACCOUNT_MODAL = 'AccountModal';
export const APP_UPDATE = 'AppUpdate';
export const APPS_FORM = 'AppForm';
export const BOTTOM_SHEET = 'BottomSheet';
export const BROWSE_CHANNELS = 'BrowseChannels';
export const CALL = 'Call';
export const CALL_PARTICIPANTS = 'CallParticipants';
export const CALL_HOST_CONTROLS = 'CallHostControls';
export const CHANNEL = 'Channel';
export const CHANNEL_ADD_MEMBERS = 'ChannelAddMembers';
export const CHANNEL_MEMBERS_LIST = 'ChannelMembersList';
export const CHANNEL_BANNER = 'ChannelBanner';
export const CHANNEL_BOOKMARK = 'ChannelBookmarkAddOrEdit';
export const CHANNEL_FILES = 'ChannelFiles';
export const CHANNEL_INFO = 'ChannelInfo';
export const CHANNEL_NOTIFICATION_PREFERENCES = 'ChannelNotificationPreferences';
export const CODE = 'Code';
export const CONVERT_GM_TO_CHANNEL = 'ConvertGMToChannel';
export const CREATE_DIRECT_MESSAGE = 'CreateDirectMessage';
export const CREATE_OR_EDIT_CHANNEL = 'CreateOrEditChannel';
export const CREATE_CATEGORY = 'CreateCategory';
export const CATEGORY_CHANNEL_PICKER = 'CategoryChannelPicker';
export const CHANNEL_CATEGORY_MENU = 'ChannelCategoryMenu';
export const CREATE_TEAM = 'CreateTeam';
export const JOIN_TEAM_QR = 'JoinTeamQR';
export const INVITE_USER_JOIN_TEAM = 'InviteUserJoinTeam';
export const INVITE_LINK = 'InviteLink';
export const COMPONENT_LIBRARY = 'ComponentLibrary';
/** 通讯录 Stack 内根屏路由名（底部 Tab 槽位见 `HOME_TAB_CONTACTS`） */
export const CONTACTS = 'Contacts';
export const CONTACTS_EMPLOYEE_LIST = 'ContactsEmployeeList';
export const CONTACTS_DEPARTMENT_DETAIL = 'ContactsDepartmentDetail';
export const CONTACTS_DEPARTMENT_BROWSE_FROM_PROFILE = 'ContactsDepartmentBrowseFromProfile';
export const CONTACTS_EMPLOYEE_PROFILE = 'ContactsEmployeeProfile';
export const CONTACTS_MANAGE = 'ContactsManage';
export const CONTACTS_SEARCH = 'ContactsSearch';
export const CONTACTS_BATCH_MOVE_MEMBERS = 'ContactsBatchMoveMembers';
export const DEPARTMENT_ADD_MEMBERS = 'DepartmentAddMembers';
export const CONTACTS_EXTERNAL = 'ContactsExternal';
export const CONTACTS_EXTERNAL_ADD = 'ContactsExternalAdd';
export const CONTACTS_SUPPLIER_ERP = 'ContactsSupplierErp';
export const INTERNAL_MEMBER_ADD = 'InternalMemberAdd';
export const TRANSFER_OWNERSHIP = 'TransferOwnership';
export const TEAM_MANAGER = 'TeamManager';
export const CONSULTATION_PANEL = 'ConsultationPanel';
export const AI_ASSISTANT_PANEL = 'AIAssistantPanel';
export const ROLE_LIST = 'RoleList';
export const ROLE_DETAIL = 'RoleDetail';
export const APPS_BROWSER = 'AppsBrowser';
export const APPS_WEBVIEW = 'AppsWebView';
export const NOTE_DETAIL = 'NoteDetail';
export const NOTE_ADD = 'NoteAdd';
export const KB_DETAIL = 'KBDetail';
export const KB_ADD = 'KBAdd';
export const KB_EDIT = 'KBEdit';
export const CUSTOM_CATEGORIES = 'CustomCategories';
export const TMP_DEV_TEST = 'TmpDevTest';
export const DEBUG_PANEL = 'DebugPanel';
export const CUSTOM_STATUS = 'CustomStatus';
export const CUSTOM_STATUS_CLEAR_AFTER = 'CustomStatusClearAfter';
export const DRAFT = 'Draft';
export const DRAFT_SCHEDULED_POST_OPTIONS = 'DraftScheduledPostOptions';
export const DRAFT_VIDEO_RECORDER = 'DraftVideoRecorder';
export const EDIT_POST = 'EditPost';
export const EDIT_CHANNEL_ANNOUNCEMENT = 'EditChannelAnnouncement';
export const EDIT_GROUP_NICKNAME = 'EditGroupNickname';
export const EDIT_GROUP_NAME = 'EditGroupName';
export const REMOVE_MEMBERS = 'RemoveMembers';
export const SEARCH = 'Search';
export const SEARCH_CHAT_HISTORY = 'SearchChatHistory';
export const EDIT_PROFILE = 'EditProfile';
export const EDIT_SERVER = 'EditServer';
export const EMOJI_PICKER = 'EmojiPicker';
export const EXTERNAL_PROFILE_CARD = 'ExternalProfileCard';
export const ADD_USER_TO_FRIENDS = 'AddUserToFriends';

// export const EXTERNAL_PROFILE_CARD_EDIT = 'ExternalProfileCardEdit';
export const EXTERNAL_PROFILE_CARD_EXTERNAL_INFO = 'ExternalProfileCardExternalInfo';
export const EXTERNAL_PROFILE_CARD_STYLE = 'ExternalProfileCardStyle';
export const FIND_CHANNELS = 'FindChannels';
export const FILE_PICKER = 'FilePicker';
export const CLOUD_DRIVE_PICKER = 'CloudDrivePicker';
export const JOINED_CHANNELS_AND_GROUPS = 'JoinedChannelsAndGroups';
export const FORGOT_PASSWORD = 'ForgotPassword';
export const FORWARD_MESSAGE = 'ForwardMessage';
export const GALLERY = 'Gallery';
export const GENERIC_OVERLAY = 'GenericOverlay';
export const GLOBAL_DRAFTS = 'GlobalDrafts';
export const GLOBAL_DRAFTS_AND_SCHEDULED_POSTS = 'GlobalDraftsAndScheduledPosts';
/** RNN 等使用的首页根屏 id；底部 Tab 槽位见 `HOME_TAB_*` */
export const HOME = 'Home';
/** 首页 `Tab.Navigator` 各槽位路由名（与 `HOME` RNN 根屏、各 Tab 内 Stack 业务屏区分） */
export const HOME_TAB_CHAT = 'HomeTabChat';
export const HOME_TAB_HOME = 'HomeTabHome';
export const HOME_TAB_WORKSPACE = 'HomeTabWorkspace';
export const HOME_TAB_APPS = 'HomeTabApps';
export const HOME_TAB_AI_AGENT = 'HomeTabAIAgent';
export const HOME_TAB_ME = 'HomeTabMe';
export const APPS_HOME = 'AppsHome';
export const APPS_MES = 'AppsMes';
export const APPS_PROMOTION = 'AppsPromotion';
export const APPS_ROLE_MANAGEMENT = 'AppsRoleManagement';
export const APPS_PRICE_LIST = 'AppsPriceList';
export const APPS_CLOUD_DRIVE = 'AppsCloudDrive';
export const APPS_KNOWLEDGE_BASE = 'AppsKnowledgeBase';
export const APPS_NOTEBOOK = 'AppsNotebook';
export const APPS_SMART_NOTEBOOK = 'AppsSmartNotebook';
export const SMART_NOTEBOOK_GRAPH = 'SmartNotebookGraph';
export const NOTEBOOK_SEARCH = 'NotebookSearch';
export const NOTEBOOK_PROFILE = 'NotebookProfile';
export const COLLAB_ERP_LIST = 'CollabErpList';
export const COLLAB_STOCK = 'CollabStock';
export const APPS_CONVERSATIONS = 'AppsConversations';
export const APPS_REPO = 'AppsRepo';
export const APPS_STATS = 'AppsStats';
export const APPS_HOT_PRODUCTS = 'AppsHotProducts';
export const APPS_APPROVALS = 'AppsApprovals';
export const APPS_FINANCE = 'AppsFinance';
export const APPS_SALES = 'AppsSales';
export const APPS_INVENTORY = 'AppsInventory';
export const APPS_WAREHOUSE_INOUT = 'AppsWarehouseInout';
/** 老库存入库（应用 Tab 内，仅 ERP 企业显示） */
export const APPS_LEGACY_STOCK = 'AppsLegacyStock';

/** 个人客户/供应商管理（my-crm 插件，非 ERP 用户；type 参数区分客户/供应商） */
export const MY_CRM_CONTACTS = 'MyCrmContacts';
export const MY_COLLAB_STACK = 'MyCollabStack';
export const MY_CRM_CONTACT_FORM = 'MyCrmContactForm';
export const MY_CRM_ORDERS = 'MyCrmOrders';
export const MY_CRM_ORDER_FORM = 'MyCrmOrderForm';
export const MY_CRM_SAMPLES = 'MyCrmSamples';
export const MY_CRM_SAMPLE_FORM = 'MyCrmSampleForm';
export const MY_CRM_PRODUCTS = 'MyCrmProducts';
export const MY_CRM_PRODUCT_FORM = 'MyCrmProductForm';
export const MY_CRM_LEDGER = 'MyLedger';
export const MY_CRM_LEDGER_FORM = 'MyLedgerForm';

/** 个人文档管理（云盘私有空间，非 ERP 用户；类型目录） */
/** 个人文档管理（复用云盘页 personalMode，用户自建文件夹分类） */
export const MY_DOCS_FOLDER = 'MyDocsFolder';

export const WORKSPACE_ORDERS = 'WorkspaceOrders';
export const WORKSPACE_PROJECTS = 'WorkspaceProjects';
export const WORKSPACE_TODOS = 'WorkspaceTodos';
export const WORKSPACE_NEWS = 'WorkspaceNews';
export const WORKSPACE_SCHEDULES = 'WorkspaceSchedules';

/** 统一机器人聊天页（AI 助手 huaxian_bot 等，技能胶囊按上下文路由） */
export const WORKSPACE_BOT_CHAT = 'WorkspaceBotChat';

/** 智能笔记 — RNN 推送页（无底部导航栏，复用应用Tab的笔记聊天页） */
export const WORKSPACE_NOTEBOOK = 'WorkspaceNotebook';

/** 工作简报 — 老板视角的团队工作汇总（RNN 推送页，复用群摘要） */
export const WORK_BRIEF = 'WorkspaceWorkBrief';
export const WORKSPACE_ERP_MODULES = 'WorkspaceErpModules';
export const ERP_CUSTOMERS = 'ErpCustomers';
export const ERP_SUPPLIERS = 'ErpSuppliers';
export const ERP_SALES_ORDERS = 'ErpSalesOrders';
export const ERP_PURCHASE_ORDERS = 'ErpPurchaseOrders';
export const ERP_WORK_ORDERS = 'ErpWorkOrders';
export const ERP_PROJECTS = 'ErpProjects';
export const ERP_STOCK = 'ErpStock';
export const ERP_QUALITY_INSPECTION = 'ErpQualityInspection';
export const ERP_SUBCONTRACTING = 'ErpSubcontracting';
export const ERP_MANUFACTURING = 'ErpManufacturing';
export const ERP_SSR = 'ErpSsr';
export const ERP_SSR_DETAIL = 'ErpSsrDetail';
export const ERP_SSR_FOR_WO = 'ErpSsrForWo';
export const ERP_JOB_CARDS = 'ErpJobCards';
export const ERP_JOB_CARD_DETAIL = 'ErpJobCardDetail';
export const ERP_CUSTOMER_DETAIL = 'ErpCustomerDetail';
export const ERP_CUSTOMER_FORM = 'ErpCustomerForm';
export const ERP_SUPPLIER_DETAIL = 'ErpSupplierDetail';
export const ERP_SUPPLIER_FORM = 'ErpSupplierForm';
export const ERP_SALES_ORDER_DETAIL = 'ErpSalesOrderDetail';
export const ERP_PURCHASE_ORDER_DETAIL = 'ErpPurchaseOrderDetail';
export const ERP_WORK_ORDER_DETAIL = 'ErpWorkOrderDetail';
export const ERP_PROJECT_DETAIL = 'ErpProjectDetail';
export const ERP_ITEM_STOCK = 'ErpItemStock';
export const ERP_QUALITY_INSPECTION_DETAIL = 'ErpQualityInspectionDetail';
export const ERP_SUBCONTRACTING_DETAIL = 'ErpSubcontractingDetail';
export const ANNOUNCEMENT_LIST = 'AnnouncementList';
export const ANNOUNCEMENT_DETAIL = 'AnnouncementDetail';
export const ANNOUNCEMENT_FORM = 'AnnouncementForm';
export const INTEGRATION_SELECTOR = 'IntegrationSelector';
export const INTERACTIVE_DIALOG = 'InteractiveDialog';
export const INVITE = 'Invite';
export const IN_APP_NOTIFICATION = 'InAppNotification';
export const JOIN_TEAM = 'JoinTeam';
export const LATEX = 'Latex';
export const LOGIN = 'Login';
export const LOGIN_ABOUT = 'LoginAbout';
export const MANAGE_CHANNEL_MEMBERS = 'ManageChannelMembers';
export const MANAGE_RESTRICTED_VIEWS = 'ManageRestrictedViews';
export const MFA = 'MFA';
export const MEDIA_VIEWER = 'MediaViewer';
/** 我的主页 Stack 内根屏路由名 */
export const MY_HOMEPAGE = 'MyHomepage';
export const ONBOARDING = 'Onboarding';
export const PDF_VIEWER = 'PdfViewer';
export const PERMALINK = 'Permalink';
export const PINNED_MESSAGES = 'PinnedMessages';
export const POST_OPTIONS = 'PostOptions';
export const POST_PRIORITY_PICKER = 'PostPriorityPicker';
export const QR_SCANNER = 'QRScanner';
export const REACTIONS = 'Reactions';
export const REPORT_PROBLEM = 'ReportProblem';
export const RESCHEDULE_DRAFT = 'RescheduleDraft';
export const REVIEW_APP = 'ReviewApp';
export const SCHEDULED_POST_OPTIONS = 'ScheduledPostOptions';
export const SELECT_TEAM = 'SelectTeam';
export const DEBUG = 'Debug';
export const SERVER = 'Server';
export const SETTINGS = 'Settings';
export const SETTINGS_ADVANCED = 'SettingsAdvanced';
export const SETTINGS_DISPLAY = 'SettingsDisplay';
export const SETTINGS_DISPLAY_CLOCK = 'SettingsDisplayClock';
export const SETTINGS_DISPLAY_THEME = 'SettingsDisplayTheme';
export const SETTINGS_DISPLAY_TIMEZONE = 'SettingsDisplayTimezone';
export const SETTINGS_DISPLAY_TIMEZONE_SELECT = 'SettingsDisplayTimezoneSelect';
export const SETTINGS_DISPLAY_LANGUAGE = 'SettingsDisplayLanguage';
export const SETTINGS_NOTIFICATION = 'SettingsNotification';
export const SETTINGS_NOTIFICATION_AUTO_RESPONDER = 'SettingsNotificationAutoResponder';
export const SETTINGS_NOTIFICATION_EMAIL = 'SettingsNotificationEmail';
export const SETTINGS_NOTIFICATION_MENTION = 'SettingsNotificationMention';
export const SETTINGS_NOTIFICATION_PUSH = 'SettingsNotificationPush';
export const SETTINGS_NOTIFICATION_CALL = 'SettingsNotificationCall';
export const MANAGE_ENTERPRISE = 'ManageEnterprise';
export const MANAGE_ENTERPRISE_DETAIL = 'ManageEnterpriseDetail';
export const SHARE_FEEDBACK = 'ShareFeedback';
export const SNACK_BAR = 'SnackBar';
export const SSO = 'SSO';
export const STARTUP_LOADING = 'StartupLoading';
export const TABLE = 'Table';
export const TEAM_SELECTOR_LIST = 'TeamSelectorList';
export const TERMS_OF_SERVICE = 'TermsOfService';
export const TEXT_VIEWER = 'TextViewer';
export const UNIFIED_FILE_VIEWER = 'UnifiedFileViewer';
export const LAUNCH_AGREEMENT = 'LaunchAgreement';
export const WEB_VIEW = 'WebView';

/** Channel list threads tab id for Events.ACTIVE_SCREEN (not a standalone RNN screen in this fork). */
export const THREAD = 'Thread';
export const USER_PROFILE = 'UserProfile';

export default {
    ABOUT,
    ACCOUNT,
    ACCOUNT_MODAL,
    APP_UPDATE,
    APPS_FORM,
    BOTTOM_SHEET,
    BROWSE_CHANNELS,
    CALL,
    CALL_PARTICIPANTS,
    CALL_HOST_CONTROLS,
    CHANNEL,
    CHANNEL_ADD_MEMBERS,
    CHANNEL_BANNER,
    CHANNEL_BOOKMARK,
    CHANNEL_FILES,
    CHANNEL_INFO,
    CHANNEL_MEMBERS_LIST,
    CHANNEL_NOTIFICATION_PREFERENCES,
    CODE,
    CONVERT_GM_TO_CHANNEL,
    COMPONENT_LIBRARY,
    CONTACTS,
    CONTACTS_EMPLOYEE_LIST,
    CONTACTS_DEPARTMENT_DETAIL,
    CONTACTS_DEPARTMENT_BROWSE_FROM_PROFILE,
    CONTACTS_EMPLOYEE_PROFILE,
    CONTACTS_MANAGE,
    CONTACTS_SEARCH,
    CONTACTS_BATCH_MOVE_MEMBERS,
    DEPARTMENT_ADD_MEMBERS,
    CONTACTS_EXTERNAL,
    CONTACTS_EXTERNAL_ADD,
    CONTACTS_SUPPLIER_ERP,
    INTERNAL_MEMBER_ADD,
    TRANSFER_OWNERSHIP,
    TEAM_MANAGER,
    CONSULTATION_PANEL,
    AI_ASSISTANT_PANEL,
    ROLE_LIST,
    ROLE_DETAIL,
    APPS_BROWSER,
    APPS_WEBVIEW,
    CUSTOM_CATEGORIES,
    TMP_DEV_TEST,
    DEBUG_PANEL,
    CREATE_DIRECT_MESSAGE,
    CREATE_OR_EDIT_CHANNEL,
    CREATE_CATEGORY,
    CATEGORY_CHANNEL_PICKER,
    CHANNEL_CATEGORY_MENU,
    CREATE_TEAM,
    JOIN_TEAM_QR,
    INVITE_USER_JOIN_TEAM,
    INVITE_LINK,
    CUSTOM_STATUS,
    CUSTOM_STATUS_CLEAR_AFTER,
    DRAFT_SCHEDULED_POST_OPTIONS,
    DRAFT_VIDEO_RECORDER,
    EDIT_POST,
    EDIT_CHANNEL_ANNOUNCEMENT,
    EDIT_GROUP_NICKNAME,
    EDIT_GROUP_NAME,
    REMOVE_MEMBERS,
    SEARCH,
    SEARCH_CHAT_HISTORY,
    EDIT_PROFILE,
    EDIT_SERVER,
    EMOJI_PICKER,
    EXTERNAL_PROFILE_CARD,
    ADD_USER_TO_FRIENDS,

    // EXTERNAL_PROFILE_CARD_EDIT,
    EXTERNAL_PROFILE_CARD_EXTERNAL_INFO,
    EXTERNAL_PROFILE_CARD_STYLE,
    FIND_CHANNELS,
    FILE_PICKER,
    CLOUD_DRIVE_PICKER,
    JOINED_CHANNELS_AND_GROUPS,
    FORGOT_PASSWORD,
    FORWARD_MESSAGE,
    GALLERY,
    GENERIC_OVERLAY,
    GLOBAL_DRAFTS,
    GLOBAL_DRAFTS_AND_SCHEDULED_POSTS,
    HOME,
    HOME_TAB_APPS,
    HOME_TAB_CHAT,
    HOME_TAB_AI_AGENT,
    HOME_TAB_ME,
    HOME_TAB_WORKSPACE,
    HOME_TAB_HOME,
    APPS_HOME,
    APPS_MES,
    APPS_PROMOTION,
    APPS_ROLE_MANAGEMENT,
    APPS_PRICE_LIST,
    APPS_CLOUD_DRIVE,
    APPS_KNOWLEDGE_BASE,
    KB_DETAIL,
    KB_ADD,
    KB_EDIT,
    APPS_NOTEBOOK,
    APPS_SMART_NOTEBOOK,
    NOTE_DETAIL,
    NOTE_ADD,
    SMART_NOTEBOOK_GRAPH,
    NOTEBOOK_SEARCH,
    NOTEBOOK_PROFILE,
    COLLAB_ERP_LIST,
    COLLAB_STOCK,
    APPS_CONVERSATIONS,
    APPS_REPO,
    APPS_STATS,
    APPS_HOT_PRODUCTS,
    APPS_APPROVALS,
    APPS_FINANCE,
    APPS_SALES,
    APPS_INVENTORY,
    APPS_WAREHOUSE_INOUT,
    APPS_LEGACY_STOCK,
    MY_CRM_CONTACTS,
    MY_COLLAB_STACK,
    MY_CRM_CONTACT_FORM,
    MY_CRM_ORDERS,
    MY_CRM_ORDER_FORM,
    MY_CRM_SAMPLES,
    MY_CRM_SAMPLE_FORM,
    MY_CRM_PRODUCTS,
    MY_CRM_PRODUCT_FORM,
    MY_CRM_LEDGER,
    MY_CRM_LEDGER_FORM,
    MY_DOCS_FOLDER,
    WORKSPACE_ORDERS,
    WORKSPACE_PROJECTS,
    WORKSPACE_TODOS,
    WORKSPACE_NEWS,
    WORKSPACE_SCHEDULES,
    WORKSPACE_BOT_CHAT,
    WORKSPACE_NOTEBOOK,
    WORK_BRIEF,
    WORKSPACE_ERP_MODULES,
    ERP_CUSTOMERS,
    ERP_SUPPLIERS,
    ERP_SALES_ORDERS,
    ERP_PURCHASE_ORDERS,
    ERP_WORK_ORDERS,
    ERP_PROJECTS,
    ERP_STOCK,
    ERP_CUSTOMER_DETAIL,
    ERP_CUSTOMER_FORM,
    ERP_SUPPLIER_DETAIL,
    ERP_SUPPLIER_FORM,
    ERP_SALES_ORDER_DETAIL,
    ERP_PURCHASE_ORDER_DETAIL,
    ERP_WORK_ORDER_DETAIL,
    ERP_PROJECT_DETAIL,
    ERP_ITEM_STOCK,
    ERP_QUALITY_INSPECTION,
    ERP_SUBCONTRACTING,
    ERP_MANUFACTURING,
    ERP_SSR,
    ERP_SSR_DETAIL,
    ERP_SSR_FOR_WO,
    ERP_JOB_CARDS,
    ERP_JOB_CARD_DETAIL,
    ERP_QUALITY_INSPECTION_DETAIL,
    ERP_SUBCONTRACTING_DETAIL,
    ANNOUNCEMENT_LIST,
    ANNOUNCEMENT_DETAIL,
    ANNOUNCEMENT_FORM,
    INTEGRATION_SELECTOR,
    INTERACTIVE_DIALOG,
    INVITE,
    IN_APP_NOTIFICATION,
    JOIN_TEAM,
    LATEX,
    LOGIN,
    LOGIN_ABOUT,
    MANAGE_CHANNEL_MEMBERS,
    MANAGE_RESTRICTED_VIEWS,
    MFA,
    MEDIA_VIEWER,
    MY_HOMEPAGE,
    ONBOARDING,
    PDF_VIEWER,
    PERMALINK,
    PINNED_MESSAGES,
    POST_OPTIONS,
    POST_PRIORITY_PICKER,
    QR_SCANNER,
    REACTIONS,
    REPORT_PROBLEM,
    RESCHEDULE_DRAFT,
    REVIEW_APP,
    SCHEDULED_POST_OPTIONS,
    SELECT_TEAM,
    DEBUG,
    SERVER,
    SETTINGS,
    SETTINGS_ADVANCED,
    SETTINGS_DISPLAY,
    SETTINGS_DISPLAY_CLOCK,
    SETTINGS_DISPLAY_THEME,
    SETTINGS_DISPLAY_TIMEZONE,
    SETTINGS_DISPLAY_TIMEZONE_SELECT,
    SETTINGS_DISPLAY_LANGUAGE,
    SETTINGS_NOTIFICATION,
    SETTINGS_NOTIFICATION_AUTO_RESPONDER,
    SETTINGS_NOTIFICATION_EMAIL,
    SETTINGS_NOTIFICATION_MENTION,
    SETTINGS_NOTIFICATION_PUSH,
    SETTINGS_NOTIFICATION_CALL,
    MANAGE_ENTERPRISE,
    MANAGE_ENTERPRISE_DETAIL,
    SHARE_FEEDBACK,
    SNACK_BAR,
    SSO,
    STARTUP_LOADING,
    TABLE,
    TEAM_SELECTOR_LIST,
    TERMS_OF_SERVICE,
    TEXT_VIEWER,
    UNIFIED_FILE_VIEWER,
    LAUNCH_AGREEMENT,
    WEB_VIEW,
    THREAD,
    USER_PROFILE,
    ...PLAYBOOKS_SCREENS,
} as const;

export const MODAL_SCREENS_WITHOUT_BACK = new Set<string>([
    BROWSE_CHANNELS,
    CHANNEL_INFO,
    CHANNEL_ADD_MEMBERS,
    CREATE_DIRECT_MESSAGE,
    CREATE_TEAM,
    CUSTOM_STATUS,
    EDIT_POST,
    EDIT_CHANNEL_ANNOUNCEMENT,
    EDIT_PROFILE,
    EDIT_SERVER,
    FIND_CHANNELS,
    GALLERY,
    MEDIA_VIEWER,
    INVITE,
    MANAGE_CHANNEL_MEMBERS,
    MANAGE_RESTRICTED_VIEWS,
    PDF_VIEWER,
    PERMALINK,
    RESCHEDULE_DRAFT,
    TEXT_VIEWER,
    UNIFIED_FILE_VIEWER,
]);

export const SCREENS_WITH_TRANSPARENT_BACKGROUND = new Set<string>([
    APP_UPDATE,
    PERMALINK,
    REVIEW_APP,
    SNACK_BAR,
    GENERIC_OVERLAY,
    CHANNEL_CATEGORY_MENU,
]);

export const SCREENS_AS_BOTTOM_SHEET = new Set<string>([
    BOTTOM_SHEET,
    DRAFT_SCHEDULED_POST_OPTIONS,
    EMOJI_PICKER,
    POST_OPTIONS,
    POST_PRIORITY_PICKER,
    REACTIONS,
    USER_PROFILE,
    CALL_PARTICIPANTS,
    CALL_HOST_CONTROLS,
    SCHEDULED_POST_OPTIONS,
]);

export const SCREENS_WITH_EXTRA_KEYBOARD = new Set<string>([CHANNEL]);

export const NOT_READY: string[] = [];
