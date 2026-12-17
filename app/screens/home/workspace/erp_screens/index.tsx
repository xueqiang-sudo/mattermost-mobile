// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback} from 'react';
import {useIntl} from 'react-intl';
import {Alert, View, Text} from 'react-native';

import {useServerUrl} from '@context/server';

import {
    fetchCustomers, fetchCustomerDetail, fetchCustomerOrders,
    createCustomer, deleteCustomer,
    fetchSuppliers, fetchSupplierOrders,
    createSupplier, deleteSupplier,
    fetchSalesOrders, createSalesOrder, deleteSalesOrder,
    fetchPurchaseOrders,
    fetchWorkOrders, createWorkOrder, stopWorkOrder,
    fetchProjects, fetchProjectTasks,
    fetchStockBalances, fetchItems,
    fetchQualityInspections,
    fetchSubcontractingOrders,
    fetchSpinningStartupRecords,
    fetchJobCards,
} from '../erp_api';

import ErpListScreen from './erp_list_screen';

import type {StackNavigationProp} from '@react-navigation/stack';

type Props = {navigation: StackNavigationProp<any>};

const formatDate = (val: any) => {
    if (!val) {return '-';}
    try {
        const d = new Date(val);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {return val;}
};

const formatMoney = (val: any, item?: any) => {
    if (val == null) {return '-';}
    const currency = item?.currency || '¥';
    return `${currency} ${Number(val).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
};

const formatProgress = (val: any, item?: any) => {
    if (item?.qty && item?.produced_qty != null) {
        return `${item.produced_qty} / ${item.qty}`;
    }
    if (val != null) {return `${val}%`;}
    return '-';
};

// 发货状态：走 i18n（erp.delivery.*）
const formatDeliveryStatus = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.delivery.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 订单状态：走 i18n（erp.status.*）
const formatOrderStatus = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.status.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 区域：ERP 默认值 "All Territories" 走 i18n
const formatTerritory = (val: any, intl: any) => {
    if (!val) {return '-';}
    if (val === 'All Territories') {
        return intl.formatMessage({id: 'erp.territory.all', defaultMessage: 'All Territories'});
    }
    return String(val);
};

// 供应商类型：走 i18n（erp.type.*，与客户类型同值集）
const formatErpType = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.type.${String(val).toLowerCase()}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 供应商分组：走 i18n（erp.supplier_group.*，ERPNext 标准分组；自建分组回退原值）
const formatSupplierGroup = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.supplier_group.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// ─── Customers ───

export const CustomersScreen = ({navigation}: Props) => {
    const intl = useIntl();
    const serverUrl = useServerUrl();

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpCustomerDetail', {name: item.name});
    }, [navigation]);

    const handleCreate = useCallback(() => {
        navigation.navigate('ErpCustomerForm', {mode: 'create'});
    }, [navigation]);

    const handleDelete = useCallback(async (item: any, refresh: () => void) => {
        try {
            await deleteCustomer(serverUrl, item.name);
            refresh();
        } catch (e: any) {
            Alert.alert(
                intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                e?.message || String(e),
            );
        }
    }, [serverUrl, intl]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.customers', defaultMessage: 'Customers'})}
            fetchFn={fetchCustomers}
            fields={[
                {key: 'customer_name', label: intl.formatMessage({id: 'erp.field.customer_name', defaultMessage: 'Customer Name'})},
                {key: 'customer_primary_contact', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'mobile_no', label: intl.formatMessage({id: 'erp.field.mobile', defaultMessage: 'Mobile'})},
                {key: 'territory', label: intl.formatMessage({id: 'erp.field.territory', defaultMessage: 'Territory'}), format: (val: any) => formatTerritory(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_customers', defaultMessage: 'Search customers...'})}
            onItemPress={handlePress}
            canCreate={true}
            onCreate={handleCreate}
            canDelete={true}
            onDelete={handleDelete}
        />
    );
};

// ─── Suppliers ───

export const SuppliersScreen = ({navigation}: Props) => {
    const intl = useIntl();
    const serverUrl = useServerUrl();

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpSupplierDetail', {name: item.name});
    }, [navigation]);

    const handleCreate = useCallback(() => {
        navigation.navigate('ErpSupplierForm', {mode: 'create'});
    }, [navigation]);

    const handleDelete = useCallback(async (item: any, refresh: () => void) => {
        try {
            await deleteSupplier(serverUrl, item.name);
            refresh();
        } catch (e: any) {
            Alert.alert(
                intl.formatMessage({id: 'erp.error', defaultMessage: 'Error'}),
                e?.message || String(e),
            );
        }
    }, [serverUrl, intl]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.suppliers', defaultMessage: 'Suppliers'})}
            fetchFn={fetchSuppliers}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier_name', defaultMessage: 'Supplier Name'})},
                {key: 'supplier_primary_contact', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'supplier_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), format: (val: any) => formatErpType(val, intl)},
                {key: 'supplier_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'}), format: (val: any) => formatSupplierGroup(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_suppliers', defaultMessage: 'Search suppliers...'})}
            onItemPress={handlePress}
            canCreate={true}
            onCreate={handleCreate}
            canDelete={true}
            onDelete={handleDelete}
        />
    );
};

// ─── Sales Orders ───

export const SalesOrdersScreen = ({navigation}: Props) => {
    const intl = useIntl();
    const serverUrl = useServerUrl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'pending', label: intl.formatMessage({id: 'erp.pending', defaultMessage: 'Pending'}), filters: [['status', 'in', ['To Deliver and Bill', 'To Deliver', 'To Bill']]]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpSalesOrderDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.sales_orders', defaultMessage: 'Sales Orders'})}
            fetchFn={fetchSalesOrders}
            tabs={tabs}
            fields={[
                {key: 'customer_name', label: intl.formatMessage({id: 'erp.field.customer', defaultMessage: 'Customer'})},
                {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'}), format: formatMoney},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'delivery_status', label: intl.formatMessage({id: 'erp.field.delivery_status', defaultMessage: 'Delivery Status'}), format: (val: any) => formatDeliveryStatus(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_orders', defaultMessage: 'Search orders...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Purchase Orders ───

export const PurchaseOrdersScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'pending', label: intl.formatMessage({id: 'erp.pending', defaultMessage: 'Pending'}), filters: [['status', 'in', ['To Receive and Bill', 'To Receive', 'To Bill']]]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpPurchaseOrderDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.purchase_orders', defaultMessage: 'Purchase Orders'})}
            fetchFn={fetchPurchaseOrders}
            tabs={tabs}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier', defaultMessage: 'Supplier'})},
                {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'}), format: formatMoney},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_orders', defaultMessage: 'Search orders...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Work Orders (Manufacturing) ───

export const WorkOrdersScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: [['status', 'not in', ['Cancelled', 'Draft']]]},
        {key: 'in_process', label: intl.formatMessage({id: 'erp.in_process', defaultMessage: 'In Process'}), filters: [['status', '=', 'In Process']]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
        {key: 'not_started', label: intl.formatMessage({id: 'erp.not_started', defaultMessage: 'Not Started'}), filters: [['status', '=', 'Not Started']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpWorkOrderDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.work_orders', defaultMessage: 'Work Orders'})}
            fetchFn={fetchWorkOrders}
            tabs={tabs}
            fields={[
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
                {key: 'produced_qty', label: intl.formatMessage({id: 'erp.field.progress', defaultMessage: 'Progress'}), format: formatProgress},
                {key: 'planned_start_date', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), format: formatDate},
                {key: 'planned_end_date', label: intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'}), format: formatDate},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_work_orders', defaultMessage: 'Search work orders...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Projects ───

export const ProjectsScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'open', label: intl.formatMessage({id: 'erp.open', defaultMessage: 'Open'}), filters: [['status', '=', 'Open']]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpProjectDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.projects', defaultMessage: 'Projects'})}
            fetchFn={fetchProjects}
            tabs={tabs}
            fields={[
                {key: 'project_name', label: intl.formatMessage({id: 'erp.field.project_name', defaultMessage: 'Project Name'})},
                {key: 'percent_complete', label: intl.formatMessage({id: 'erp.field.progress', defaultMessage: 'Progress'}), format: (val: any) => val != null ? `${val}%` : '-'},
                {key: 'expected_start_date', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), format: formatDate},
                {key: 'expected_end_date', label: intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'}), format: formatDate},
                {key: 'priority', label: intl.formatMessage({id: 'erp.field.priority', defaultMessage: 'Priority'}), format: (val: any) => formatPriority(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_projects', defaultMessage: 'Search projects...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Spinning Startup Records (生产开机单) ───

export const SpinningStartupRecordsScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'waiting', label: intl.formatMessage({id: 'erp.ssr.phase.waiting', defaultMessage: '待上机'}), filters: [['startup_phase', '=', '待上机']]},
        {key: 'starting', label: intl.formatMessage({id: 'erp.ssr.phase.starting', defaultMessage: '上机中'}), filters: [['startup_phase', '=', '上机中']]},
        {key: 'producing', label: intl.formatMessage({id: 'erp.ssr.phase.producing', defaultMessage: '生产中'}), filters: [['startup_phase', '=', '生产中']]},
        {key: 'done', label: intl.formatMessage({id: 'erp.ssr.phase.done', defaultMessage: '已完成'}), filters: [['startup_phase', '=', '已完成']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpSsrDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.ssr', defaultMessage: '开机单'})}
            fetchFn={fetchSpinningStartupRecords}
            tabs={tabs}
            statusKey='startup_phase'
            fields={[
                {key: 'name', label: intl.formatMessage({id: 'erp.ssr.field.doc_no', defaultMessage: '单号'})},
                {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
                {key: 'work_order', label: intl.formatMessage({id: 'erp.ssr.field.work_order', defaultMessage: '工单'})},
                {key: 'startup_date', label: intl.formatMessage({id: 'erp.ssr.field.startup_date', defaultMessage: '开机日期'}), format: formatDate},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_ssr', defaultMessage: '搜索开机单/工单/机台...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Job Cards (工序作业卡) ───

export const JobCardsScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: [['docstatus', '<', 2]]},
        {key: 'open', label: intl.formatMessage({id: 'erp.job_card.open', defaultMessage: '待作业'}), filters: [['docstatus', '<', 2], ['status', 'in', ['Open', 'Material Transferred']]]},
        {key: 'wip', label: intl.formatMessage({id: 'erp.job_card.wip', defaultMessage: '作业中'}), filters: [['docstatus', '<', 2], ['status', '=', 'Work In Progress']]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['docstatus', '=', 1], ['status', '=', 'Completed']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpJobCardDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.job_cards', defaultMessage: '作业卡'})}
            fetchFn={fetchJobCards}
            tabs={tabs}
            fields={[
                {key: 'operation', label: intl.formatMessage({id: 'erp.job_card.field.operation', defaultMessage: '工序'})},
                {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
                {key: 'work_order', label: intl.formatMessage({id: 'erp.ssr.field.work_order', defaultMessage: '工单'})},
                {key: 'total_completed_qty', label: intl.formatMessage({id: 'erp.job_card.field.completed_qty', defaultMessage: '完成数量'}), format: (val: any, item: any) => (val != null || item?.for_quantity != null) ? `${val ?? 0} / ${item?.for_quantity ?? '-'}` : '-'},
                {key: 'total_time_in_mins', label: intl.formatMessage({id: 'erp.job_card.field.total_time', defaultMessage: '总工时(分)'}), format: (val: any) => val != null ? String(val) : '-'},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_job_cards', defaultMessage: '搜索工序/机台/工单...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Stock / Inventory ───

export const StockScreen = ({navigation}: Props) => {
    const intl = useIntl();

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.stock', defaultMessage: 'Stock'})}
            fetchFn={fetchItems}
            fields={[
                {key: 'item_name', label: intl.formatMessage({id: 'erp.field.item_name', defaultMessage: 'Item Name'})},
                {key: 'item_code', label: intl.formatMessage({id: 'erp.field.item_code', defaultMessage: 'Item Code'})},
                {key: 'item_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'})},
                {key: 'stock_uom', label: intl.formatMessage({id: 'erp.field.uom', defaultMessage: 'UOM'})},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_items', defaultMessage: 'Search items...'})}
            onItemPress={(item) => navigation.navigate('ErpItemStock', {itemCode: item.item_code, itemName: item.item_name})}
        />
    );
};

// ─── Quality Inspection ───

// 质检类型：走 i18n（erp.inspection_type.*）
const formatInspectionType = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.inspection_type.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 优先级：走 i18n（erp.priority.*）
const formatPriority = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.priority.${String(val).toLowerCase()}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

export const QualityInspectionScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'accepted', label: intl.formatMessage({id: 'erp.accepted', defaultMessage: 'Accepted'}), filters: [['status', '=', 'Accepted']]},
        {key: 'rejected', label: intl.formatMessage({id: 'erp.rejected', defaultMessage: 'Rejected'}), filters: [['status', '=', 'Rejected']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpQualityInspectionDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.quality_inspection', defaultMessage: '质检'})}
            fetchFn={fetchQualityInspections}
            tabs={tabs}
            fields={[
                {key: 'item_name', label: intl.formatMessage({id: 'erp.field.item_name', defaultMessage: 'Item Name'})},
                {key: 'inspection_type', label: intl.formatMessage({id: 'erp.field.inspection_type', defaultMessage: 'Inspection Type'}), format: (val: any) => formatInspectionType(val, intl)},
                {key: 'report_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_qi', defaultMessage: 'Search quality inspections...'})}
            onItemPress={handlePress}
        />
    );
};

// ─── Subcontracting ───

export const SubcontractingScreen = ({navigation}: Props) => {
    const intl = useIntl();

    const tabs = [
        {key: 'all', label: intl.formatMessage({id: 'erp.all', defaultMessage: 'All'}), filters: []},
        {key: 'open', label: intl.formatMessage({id: 'erp.open', defaultMessage: 'Open'}), filters: [['status', 'in', ['Open', 'Material Transferred', 'Partially Received']]]},
        {key: 'completed', label: intl.formatMessage({id: 'erp.completed', defaultMessage: 'Completed'}), filters: [['status', '=', 'Completed']]},
    ];

    const handlePress = useCallback(async (item: any) => {
        navigation.navigate('ErpSubcontractingDetail', {name: item.name});
    }, [navigation]);

    return (
        <ErpListScreen
            navigation={navigation}
            title={intl.formatMessage({id: 'erp.subcontracting', defaultMessage: '委外'})}
            fetchFn={fetchSubcontractingOrders}
            tabs={tabs}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier', defaultMessage: 'Supplier'})},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'total_qty', label: intl.formatMessage({id: 'erp.field.qty', defaultMessage: 'Qty'})},
                {key: 'per_received', label: intl.formatMessage({id: 'erp.field.received', defaultMessage: 'Received'}), format: formatProgress},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
            ]}
            searchPlaceholder={intl.formatMessage({id: 'erp.placeholder.search_subcontracting', defaultMessage: 'Search subcontracting orders...'})}
            onItemPress={handlePress}
        />
    );
};
