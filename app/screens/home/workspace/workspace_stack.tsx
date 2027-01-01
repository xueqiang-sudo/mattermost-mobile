// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {createStackNavigator, type StackNavigationProp} from '@react-navigation/stack';
import React from 'react';
import {TouchableOpacity} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {Screens} from '@constants';
import {useTheme} from '@context/theme';
import {getChatListBackdropColor} from '@utils/theme';

import type TeamModel from '@typings/database/models/servers/team';

import CompanyNewsScreen from './company_news_screen';
import ErpModulesScreen from './erp_modules_screen';
import ManufacturingPlanScreen from './manufacturing_plan_screen';
import SSRsForWorkOrderScreen from './ssr_for_wo_screen';
import SchedulesScreen from './schedules_screen';
import WorkBriefScreen from './work_brief_screen';
import NotebookListScreen from '../apps/smart_notebook/notebook_list_screen';
import TodosScreen from './todos_screen';
import WorkspaceScreen from './workspace_screen';
import {
    CustomersScreen, SuppliersScreen, SalesOrdersScreen,
    PurchaseOrdersScreen, WorkOrdersScreen, ProjectsScreen as ErpProjectsScreen,
    StockScreen, QualityInspectionScreen, SubcontractingScreen,
    SpinningStartupRecordsScreen, JobCardsScreen,
} from './erp_screens';
import {
    CustomerDetailScreen, CustomerFormScreen,
    SupplierDetailScreen, SupplierFormScreen,
    SalesOrderDetailScreen, SalesOrderFormScreen,
    PurchaseOrderDetailScreen,
    WorkOrderDetailScreen, WorkOrderFormScreen,
    ProjectDetailScreen,
    ItemStockScreen,
    QualityInspectionDetailScreen,
    SubcontractingDetailScreen,
    SpinningStartupRecordDetailScreen, JobCardDetailScreen,
} from './erp_screens/detail_and_form_screens';
import AppWebView from '../apps/app_webview';
import CloudDriveScreen from '../apps/cloud_drive/cloud_drive_screen';
import CollabErpListScreen from '../apps/collab_erp_list_screen';
import CollabStockScreen from '../apps/collab_stock_screen';
import PromotionScreen from '../apps/promotion/promotion_screen';
import ApprovalsScreen from '../apps/erp/approvals_screen';
import FinanceScreen from '../apps/erp/finance_screen';
import HotProductsScreen from '../apps/erp/hot_products_screen';
import InventoryScreen from '../apps/erp/inventory_screen';
import WarehouseInoutScreen from '../apps/erp/warehouse_inout_screen';
import SalesScreen from '../apps/erp/sales_screen';
import MesScreen from '../apps/mes/mes_screen';
import MyCrmContactFormScreen from '../apps/my_crm/my_crm_form_screen';
import MyCrmListScreen from '../apps/my_crm/my_crm_list_screen';
import MyLedgerFormScreen from '../apps/my_crm/my_ledger_form_screen';
import MyLedgerScreen from '../apps/my_crm/my_ledger_screen';
import MyOrderFormScreen from '../apps/my_crm/my_order_form_screen';
import MyOrdersScreen from '../apps/my_crm/my_orders_screen';
import MyProductFormScreen from '../apps/my_crm/my_product_form_screen';
import MyProductsScreen from '../apps/my_crm/my_products_screen';
import MySampleFormScreen from '../apps/my_crm/my_sample_form_screen';
import MySamplesScreen from '../apps/my_crm/my_samples_screen';
import AnnouncementListScreen from '../channel_list/company_announcements/announcement_list_screen';
import AnnouncementDetailScreen from '../channel_list/company_announcements/announcement_detail_screen';
import AnnouncementFormScreen from '../channel_list/company_announcements/announcement_form_screen';

const Stack = createStackNavigator();

type WorkspaceStackProps = {
    currentTeam?: TeamModel;
};

export function WorkspaceStack({currentTeam}: WorkspaceStackProps) {
    const theme = useTheme();
    const headerBg = getChatListBackdropColor(theme);

    /**
     * 首页直达列表页的显式返回键（参照 my_collab_wrapper 的 withRootBack）。
     * 背景：冷启动后首次从首页推入本嵌套栈时，React Navigation 默认返回箭头不渲染
     * （先点过消息频道再回来就正常）；显式 headerLeft 保证返回键恒可用。
     * 栈内可返回走 goBack()；栈状态异常（canGoBack 为 false）时 reset 回首页根。
     */
    const withRootBack = (title: string) => ({navigation}: {navigation: StackNavigationProp<Record<string, object | undefined>>}) => ({
        title,
        headerLeft: () => (
            <TouchableOpacity
                onPress={() => {
                    if (navigation.canGoBack()) {
                        navigation.goBack();
                    } else {
                        navigation.reset({index: 0, routes: [{name: Screens.HOME_TAB_WORKSPACE}]});
                    }
                }}
                style={{paddingHorizontal: 8, paddingVertical: 6}}
                hitSlop={{top: 12, bottom: 12, left: 12, right: 12}}
                testID='workspace_stack.root_back'
            >
                <CompassIcon
                    name='arrow-left'
                    size={24}
                    color={theme.centerChannelColor}
                />
            </TouchableOpacity>
        ),
    });

    return (
        <Stack.Navigator
            initialRouteName={Screens.HOME_TAB_WORKSPACE}
            screenOptions={{
                headerStyle: {backgroundColor: headerBg},
                headerTintColor: theme.centerChannelColor,
                headerTitleAlign: 'center',
                headerTitleStyle: {fontWeight: '600', fontSize: 17, color: theme.centerChannelColor},
                headerBackTitleVisible: false,
            }}
        >
            {/* ── 首页（= 工作台页，Tab 根屏；角色权限决定卡片可见性） ── */}
            <Stack.Screen name={Screens.HOME_TAB_WORKSPACE} options={{title: '首页'}}>
                {() => <WorkspaceScreen currentTeam={currentTeam}/>}
            </Stack.Screen>
            <Stack.Screen name={Screens.WORKSPACE_ERP_MODULES} component={ErpModulesScreen} options={{title: 'ERP'}}/>
            <Stack.Screen name={Screens.WORKSPACE_TODOS} component={TodosScreen} options={{title: 'Todos'}}/>
            <Stack.Screen name={Screens.WORKSPACE_NEWS} component={CompanyNewsScreen} options={{title: 'News'}}/>
            <Stack.Screen name={Screens.WORKSPACE_SCHEDULES} component={SchedulesScreen} options={{title: '日程安排'}}/>
            <Stack.Screen name={Screens.WORK_BRIEF} component={WorkBriefScreen} options={{headerShown: false}}/>

            {/* ── 智能笔记日期列表（首页卡片/应用Tab共用；点日期→sn_频道当日视图） ── */}
            <Stack.Screen name={Screens.APPS_NOTEBOOK} component={NotebookListScreen} options={{title: '智能笔记列表'}}/>

            {/* ── 个人客户/供应商管理（my-crm 插件，非 ERP 用户） ── */}
            <Stack.Screen
                name={Screens.MY_CRM_CONTACTS}
                component={MyCrmListScreen}
                options={withRootBack('客户管理')}
            />
            <Stack.Screen
                name={Screens.MY_CRM_CONTACT_FORM}
                component={MyCrmContactFormScreen}
                options={{title: '添加'}}
            />

            {/* ── 个人订单管理（挂在客户/供应商下，同存 my-crm 插件） ── */}
            <Stack.Screen
                name={Screens.MY_CRM_ORDERS}
                component={MyOrdersScreen}
                options={withRootBack('订单管理')}
            />
            <Stack.Screen
                name={Screens.MY_CRM_ORDER_FORM}
                component={MyOrderFormScreen}
                options={{title: '新建订单'}}
            />

            {/* ── 个人打样管理（挂在客户下，同存 my-crm 插件；列表直进表单编辑） ── */}
            <Stack.Screen
                name={Screens.MY_CRM_SAMPLES}
                component={MySamplesScreen}
                options={withRootBack('打样管理')}
            />
            <Stack.Screen
                name={Screens.MY_CRM_SAMPLE_FORM}
                component={MySampleFormScreen}
                options={{title: '新建打样'}}
            />

            {/* ── 个人产品管理（prod_bot 对话自动入库 + 手动维护，动态字段） ── */}
            <Stack.Screen
                name={Screens.MY_CRM_PRODUCTS}
                component={MyProductsScreen}
                options={withRootBack('产品管理')}
            />
            <Stack.Screen
                name={Screens.MY_CRM_PRODUCT_FORM}
                component={MyProductFormScreen}
                options={{title: '添加产品'}}
            />

            {/* ── 个人流水账（collab Frappe 存储，finance_bot 对话自动记账 + 手动） ── */}
            <Stack.Screen
                name={Screens.MY_CRM_LEDGER}
                component={MyLedgerScreen}
                options={withRootBack('流水账')}
            />
            <Stack.Screen
                name={Screens.MY_CRM_LEDGER_FORM}
                component={MyLedgerFormScreen}
                options={{title: '记一笔'}}
            />

            {/* ── 个人文档管理（云盘私有空间，用户自建文件夹分类，复用云盘页） ── */}
            <Stack.Screen
                name={Screens.MY_DOCS_FOLDER}
                component={CloudDriveScreen}
                options={withRootBack('文档管理')}
            />

            {/* ── 推广统计（非 ERP 首页卡，复用应用 Tab 同款组件双栈注册） ── */}
            <Stack.Screen
                name={Screens.APPS_PROMOTION}
                component={PromotionScreen}
                options={withRootBack('推广统计')}
            />

            {/* ── collab 轨道（非 ERP 轻用户）只读列表屏（配置驱动 7 doctype；
                标题/右上角「+」由屏内 setOptions 设置） ── */}
            <Stack.Screen
                name={Screens.COLLAB_ERP_LIST}
                component={CollabErpListScreen}
                options={withRootBack('')}
            />
            <Stack.Screen
                name={Screens.COLLAB_STOCK}
                component={CollabStockScreen}
                options={withRootBack('库存')}
            />

            {/* ── 公司动态（与 ERP 页面同一导航栈：栈头 header + headerRight 发布按钮） ── */}
            <Stack.Screen name={Screens.ANNOUNCEMENT_LIST} component={AnnouncementListScreen} options={{title: '公司动态'}}/>
            <Stack.Screen name={Screens.ANNOUNCEMENT_DETAIL} component={AnnouncementDetailScreen} options={{title: '公告详情'}}/>
            <Stack.Screen name={Screens.ANNOUNCEMENT_FORM} component={AnnouncementFormScreen} options={{title: '发布公告'}}/>

            {/* ── ERP module screens ── */}
            <Stack.Screen name={Screens.ERP_CUSTOMERS} component={CustomersScreen} options={{title: 'Customers'}}/>
            <Stack.Screen name={Screens.ERP_SUPPLIERS} component={SuppliersScreen} options={{title: 'Suppliers'}}/>
            <Stack.Screen name={Screens.ERP_SALES_ORDERS} component={SalesOrdersScreen} options={{title: 'Sales Orders'}}/>
            <Stack.Screen name={Screens.ERP_PURCHASE_ORDERS} component={PurchaseOrdersScreen} options={{title: 'Purchase Orders'}}/>
            <Stack.Screen name={Screens.ERP_WORK_ORDERS} component={WorkOrdersScreen} options={{title: 'Manufacturing'}}/>
            {/* 生产制造主页 = 生产计划（与 webapp 对齐，总览屏 manufacturing_overview_screen 保留 dormant） */}
            <Stack.Screen name={Screens.ERP_MANUFACTURING} component={ManufacturingPlanScreen} options={{title: '生产计划'}}/>
            <Stack.Screen name={Screens.ERP_SSR_FOR_WO} component={SSRsForWorkOrderScreen} options={{title: '开机单'}}/>
            <Stack.Screen name={Screens.ERP_SSR} component={SpinningStartupRecordsScreen} options={{title: '开机单'}}/>
            <Stack.Screen name={Screens.ERP_JOB_CARDS} component={JobCardsScreen} options={{title: '作业卡'}}/>
            <Stack.Screen name={Screens.ERP_PROJECTS} component={ErpProjectsScreen} options={{title: 'Projects'}}/>
            <Stack.Screen name={Screens.ERP_STOCK} component={StockScreen} options={{title: 'Stock'}}/>
            <Stack.Screen name={Screens.ERP_QUALITY_INSPECTION} component={QualityInspectionScreen} options={{title: '质检'}}/>
            <Stack.Screen name={Screens.ERP_SUBCONTRACTING} component={SubcontractingScreen} options={{title: '委外'}}/>

            {/* ── ERP detail/form screens ── */}
            <Stack.Screen name={Screens.ERP_CUSTOMER_DETAIL} component={CustomerDetailScreen} options={{title: 'Customer Detail'}}/>
            <Stack.Screen name={Screens.ERP_CUSTOMER_FORM} component={CustomerFormScreen} options={{title: 'Edit Customer'}}/>
            <Stack.Screen name={Screens.ERP_SUPPLIER_DETAIL} component={SupplierDetailScreen} options={{title: 'Supplier Detail'}}/>
            <Stack.Screen name={Screens.ERP_SUPPLIER_FORM} component={SupplierFormScreen} options={{title: 'Edit Supplier'}}/>
            <Stack.Screen name={Screens.ERP_SALES_ORDER_DETAIL} component={SalesOrderDetailScreen} options={{title: 'Order Detail'}}/>
            <Stack.Screen name={Screens.ERP_SALES_ORDER_DETAIL + 'Form'} component={SalesOrderFormScreen} options={{title: 'Edit Order'}}/>
            <Stack.Screen name={Screens.ERP_PURCHASE_ORDER_DETAIL} component={PurchaseOrderDetailScreen} options={{title: 'PO Detail'}}/>
            <Stack.Screen name={Screens.ERP_WORK_ORDER_DETAIL} component={WorkOrderDetailScreen} options={{title: 'Work Order Detail'}}/>
            <Stack.Screen name={Screens.ERP_SSR_DETAIL} component={SpinningStartupRecordDetailScreen} options={{title: '开机单详情'}}/>
            <Stack.Screen name={Screens.ERP_JOB_CARD_DETAIL} component={JobCardDetailScreen} options={{title: '作业卡详情'}}/>
            <Stack.Screen name={Screens.ERP_WORK_ORDER_DETAIL + 'Form'} component={WorkOrderFormScreen} options={{title: 'Edit Work Order'}}/>
            <Stack.Screen name={Screens.ERP_PROJECT_DETAIL} component={ProjectDetailScreen} options={{title: 'Project Detail'}}/>
            <Stack.Screen name={Screens.ERP_ITEM_STOCK} component={ItemStockScreen} options={{title: 'Stock Detail'}}/>
            <Stack.Screen name={Screens.ERP_QUALITY_INSPECTION_DETAIL} component={QualityInspectionDetailScreen} options={{title: '质检详情'}}/>
            <Stack.Screen name={Screens.ERP_SUBCONTRACTING_DETAIL} component={SubcontractingDetailScreen} options={{title: '委外详情'}}/>

            {/* ── Shared app screens (used by both workspace cards & ERP modules) ── */}
            <Stack.Screen name={Screens.APPS_WEBVIEW} component={AppWebView} options={{headerShown: false}}/>
            <Stack.Screen name={Screens.APPS_HOT_PRODUCTS} component={HotProductsScreen} options={{title: 'Hot Products'}}/>
            <Stack.Screen name={Screens.APPS_INVENTORY} component={InventoryScreen} options={{title: 'Inventory'}}/>
            <Stack.Screen name={Screens.APPS_FINANCE} component={FinanceScreen} options={{title: 'Finance'}}/>
            <Stack.Screen name={Screens.APPS_SALES} component={SalesScreen} options={{title: 'Sales'}}/>
            <Stack.Screen name={Screens.APPS_APPROVALS} component={ApprovalsScreen} options={{title: 'Approvals'}}/>
            <Stack.Screen name={Screens.APPS_WAREHOUSE_INOUT} component={WarehouseInoutScreen} options={{title: 'Stock In/Out'}}/>
            <Stack.Screen name={Screens.APPS_MES} component={MesScreen} options={{headerShown: false}}/>
        </Stack.Navigator>
    );
};
