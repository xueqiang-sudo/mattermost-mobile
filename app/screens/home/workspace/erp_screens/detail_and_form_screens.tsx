// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';
import {useIntl} from 'react-intl';
import {Text, TouchableOpacity} from 'react-native';

import CompassIcon from '@components/compass_icon';
import {useTheme} from '@context/theme';
import {makeStyleSheetFromTheme} from '@utils/theme';

import {
    fetchCustomerDetail, fetchCustomerOrders,
    createCustomer, updateCustomer, deleteCustomer,
    fetchSupplierDetail, fetchSupplierOrders,
    createSupplier, updateSupplier, deleteSupplier,
    fetchSalesOrderDetail,
    createSalesOrder, updateSalesOrder, deleteSalesOrder,
    fetchPurchaseOrderDetail,
    fetchWorkOrderDetail,
    createWorkOrder, updateWorkOrder,
    fetchProjectDetail, fetchProjectTasks,
    fetchStockBalances,
    fetchQualityInspectionDetail,
    fetchSubcontractingOrderDetail,
    fetchSpinningStartupRecordDetail,
    fetchJobCardDetail,
} from '../erp_api';

import ErpDetailScreen from './erp_detail_screen';
import ErpFormScreen from './erp_form_screen';

const formatDate = (val: any) => {
    if (!val) {return '-';}
    try {
        const d = new Date(val);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {return val;}
};

const formatDateTime = (val: any) => {
    if (!val) {return '-';}
    try {
        const d = new Date(val);
        return `${formatDate(val)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {return val;}
};

// 工单详情「开机单」跳转入口按钮（extraRender 用）
const getExtraStyles = makeStyleSheetFromTheme((theme: Theme) => ({
    ssrEntryButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: theme.buttonBg,
        borderRadius: 10,
        padding: 14,
        marginBottom: 12,
    },
    ssrEntryText: {
        color: theme.buttonColor,
        fontWeight: '600',
    },
}));

const formatMoney = (val: any, item?: any) => {
    if (val == null) {return '-';}
    return `${item?.currency || '¥'} ${Number(val).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
};

// 客户/供应商类型：走 i18n（erp.type.*）
const formatErpType = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.type.${String(val).toLowerCase()}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 订单状态：走 i18n（erp.status.*）
const formatOrderStatus = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.status.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 发货状态：走 i18n（erp.delivery.*）
const formatDeliveryStatus = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.delivery.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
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

// 供应商分组：走 i18n（erp.supplier_group.*，ERPNext 标准分组；自建分组回退原值）
const formatSupplierGroup = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.supplier_group.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 开票状态：走 i18n（erp.billing.*）
const formatBillingStatus = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.billing.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 优先级：走 i18n（erp.priority.*）
const formatPriority = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.priority.${String(val).toLowerCase()}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// 质检类型：走 i18n（erp.inspection_type.*）
const formatInspectionType = (val: any, intl: any) => {
    if (!val) {return '-';}
    const key = `erp.inspection_type.${String(val).toLowerCase().replace(/\s+/g, '_')}`;
    return intl.formatMessage({id: key, defaultMessage: val});
};

// ─── Customer Detail ───

export const CustomerDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.customer', defaultMessage: 'Customer Detail'})}
            fetchDetailFn={fetchCustomerDetail}
            fields={[
                {key: 'customer_name', label: intl.formatMessage({id: 'erp.field.customer_name', defaultMessage: 'Customer Name'})},
                {key: 'customer_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), format: (val: any) => formatErpType(val, intl)},
                {key: 'customer_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'})},
                {key: 'territory', label: intl.formatMessage({id: 'erp.field.territory', defaultMessage: 'Territory'}), format: (val: any) => formatTerritory(val, intl)},
                {key: 'customer_primary_contact', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'customer_primary_address', label: intl.formatMessage({id: 'erp.field.address', defaultMessage: 'Address'})},
                {key: 'industry', label: intl.formatMessage({id: 'erp.field.industry', defaultMessage: 'Industry'})},
                {key: 'modified', label: intl.formatMessage({id: 'erp.field.updated', defaultMessage: 'Updated'}), format: formatDate},
            ]}
            subLists={[{
                title: intl.formatMessage({id: 'erp.sublist.order_history', defaultMessage: 'Order History'}),
                fetchFn: fetchCustomerOrders,
                fields: [
                    {key: 'name', label: intl.formatMessage({id: 'erp.field.order_no', defaultMessage: 'Order No.'})},
                    {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'}), format: formatMoney},
                    {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                    {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                    {key: 'delivery_status', label: intl.formatMessage({id: 'erp.field.delivery', defaultMessage: 'Delivery'}), format: (val: any) => formatDeliveryStatus(val, intl)},
                ],
            }]}
            // 暂时隐藏编辑/删除入口，恢复时取消注释
            // canEdit={true}
            // editScreen='ErpCustomerForm'
            // canDelete={true}
            // deleteFn={deleteCustomer}
        />
    );
};

// ─── Customer Form ───

export const CustomerFormScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpFormScreen
            {...props}
            title={intl.formatMessage({id: 'erp.form.customer', defaultMessage: 'Customer'})}
            fields={[
                {key: 'customer_name', label: intl.formatMessage({id: 'erp.field.customer_name', defaultMessage: 'Customer Name'}), required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.customer_name', defaultMessage: 'Enter customer name'})},
                {key: 'customer_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), type: 'select', required: true, defaultValue: 'Company', options: [
                    {label: intl.formatMessage({id: 'erp.type.company', defaultMessage: 'Company'}), value: 'Company'},
                    {label: intl.formatMessage({id: 'erp.type.individual', defaultMessage: 'Individual'}), value: 'Individual'},
                    {label: intl.formatMessage({id: 'erp.type.partnership', defaultMessage: 'Partnership'}), value: 'Partnership'},
                ]},
                {key: 'customer_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'}), placeholder: intl.formatMessage({id: 'erp.placeholder.group', defaultMessage: 'e.g. Commercial, Individual'})},
                {key: 'territory', label: intl.formatMessage({id: 'erp.field.territory', defaultMessage: 'Territory'}), placeholder: intl.formatMessage({id: 'erp.placeholder.territory', defaultMessage: 'e.g. China, All Territories'})},
            ]}
            createFn={createCustomer}
            updateFn={updateCustomer}
        />
    );
};

// ─── Supplier Detail ───

export const SupplierDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.supplier', defaultMessage: 'Supplier Detail'})}
            fetchDetailFn={fetchSupplierDetail}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier_name', defaultMessage: 'Supplier Name'})},
                {key: 'supplier_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), format: (val: any) => formatErpType(val, intl)},
                {key: 'supplier_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'}), format: (val: any) => formatSupplierGroup(val, intl)},
                {key: 'supplier_primary_contact', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'modified', label: intl.formatMessage({id: 'erp.field.updated', defaultMessage: 'Updated'}), format: formatDate},
            ]}
            subLists={[{
                title: intl.formatMessage({id: 'erp.sublist.purchase_orders', defaultMessage: 'Purchase Orders'}),
                fetchFn: fetchSupplierOrders,
                fields: [
                    {key: 'name', label: intl.formatMessage({id: 'erp.field.order_no', defaultMessage: 'Order No.'})},
                    {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'}), format: formatMoney},
                    {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                    {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                ],
            }]}
            canEdit={true}
            editScreen='ErpSupplierForm'
            canDelete={true}
            deleteFn={deleteSupplier}
        />
    );
};

// ─── Supplier Form ───

export const SupplierFormScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpFormScreen
            {...props}
            title={intl.formatMessage({id: 'erp.form.supplier', defaultMessage: 'Supplier'})}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier_name', defaultMessage: 'Supplier Name'}), required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.supplier_name', defaultMessage: 'Enter supplier name'})},
                {key: 'supplier_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), type: 'select', required: true, defaultValue: 'Company', options: [
                    {label: intl.formatMessage({id: 'erp.type.company', defaultMessage: 'Company'}), value: 'Company'},
                    {label: intl.formatMessage({id: 'erp.type.individual', defaultMessage: 'Individual'}), value: 'Individual'},
                    {label: intl.formatMessage({id: 'erp.type.partnership', defaultMessage: 'Partnership'}), value: 'Partnership'},
                ]},
                {key: 'supplier_group', label: intl.formatMessage({id: 'erp.field.group', defaultMessage: 'Group'}), placeholder: intl.formatMessage({id: 'erp.placeholder.group', defaultMessage: 'e.g. Raw Material, Services'})},
            ]}
            createFn={createSupplier}
            updateFn={updateSupplier}
        />
    );
};

// ─── Sales Order Detail ───

export const SalesOrderDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.sales_order', defaultMessage: 'Order Detail'})}
            fetchDetailFn={fetchSalesOrderDetail}
            fields={[
                {key: 'customer_name', label: intl.formatMessage({id: 'erp.field.customer', defaultMessage: 'Customer'})},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.order_date', defaultMessage: 'Order Date'}), format: formatDate},
                {key: 'delivery_date', label: intl.formatMessage({id: 'erp.field.delivery_date', defaultMessage: 'Delivery Date'}), format: formatDate},
                {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.total', defaultMessage: 'Total'}), format: formatMoney},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'delivery_status', label: intl.formatMessage({id: 'erp.field.delivery_status', defaultMessage: 'Delivery Status'}), format: (val: any) => formatDeliveryStatus(val, intl)},
                {key: 'billing_status', label: intl.formatMessage({id: 'erp.field.billing_status', defaultMessage: 'Billing Status'}), format: (val: any) => formatBillingStatus(val, intl)},
                {key: 'contact_person', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'contact_mobile', label: intl.formatMessage({id: 'erp.field.phone', defaultMessage: 'Phone'})},
                {key: 'customer_address', label: intl.formatMessage({id: 'erp.field.address', defaultMessage: 'Address'})},
            ]}
            // 暂时隐藏左上角状态徽标（To Deliver and Bill）
            hideStatusBadge
            // 暂时隐藏编辑/删除入口，恢复时取消注释
            // canEdit={true}
            // editScreen='ErpSalesOrderDetailForm'
            // canDelete={true}
            // deleteFn={deleteSalesOrder}
        />
    );
};

// ─── Sales Order Form ───

export const SalesOrderFormScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpFormScreen
            {...props}
            title={intl.formatMessage({id: 'erp.form.sales_order', defaultMessage: 'Sales Order'})}
            fields={[
                {key: 'customer', label: intl.formatMessage({id: 'erp.field.customer', defaultMessage: 'Customer'}), required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.customer_name', defaultMessage: 'Enter customer name'})},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.order_date', defaultMessage: 'Order Date'}), required: true, placeholder: 'YYYY-MM-DD'},
                {key: 'delivery_date', label: intl.formatMessage({id: 'erp.field.delivery_date', defaultMessage: 'Delivery Date'}), placeholder: 'YYYY-MM-DD'},
                {key: 'order_type', label: intl.formatMessage({id: 'erp.field.type', defaultMessage: 'Type'}), type: 'select', defaultValue: 'Sales', options: [
                    {label: intl.formatMessage({id: 'erp.type.sales', defaultMessage: 'Sales'}), value: 'Sales'},
                    {label: intl.formatMessage({id: 'erp.type.maintenance', defaultMessage: 'Maintenance'}), value: 'Maintenance'},
                ]},
            ]}
            createFn={createSalesOrder}
            updateFn={updateSalesOrder}
        />
    );
};

// ─── Purchase Order Detail ───

export const PurchaseOrderDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.purchase_order', defaultMessage: 'PO Detail'})}
            fetchDetailFn={fetchPurchaseOrderDetail}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier', defaultMessage: 'Supplier'})},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.order_date', defaultMessage: 'Order Date'}), format: formatDate},
                {key: 'schedule_date', label: intl.formatMessage({id: 'erp.field.schedule_date', defaultMessage: 'Expected Arrival'}), format: formatDate},
                {key: 'grand_total', label: intl.formatMessage({id: 'erp.field.total', defaultMessage: 'Total'}), format: formatMoney},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'contact_person', label: intl.formatMessage({id: 'erp.field.contact', defaultMessage: 'Contact'})},
                {key: 'contact_mobile', label: intl.formatMessage({id: 'erp.field.phone', defaultMessage: 'Phone'})},
            ]}
        />
    );
};

// ─── Work Order Detail ───

export const WorkOrderDetailScreen = (props: any) => {
    const intl = useIntl();
    const theme = useTheme();
    const styles = getExtraStyles(theme);
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.work_order', defaultMessage: 'Work Order Detail'})}
            fetchDetailFn={fetchWorkOrderDetail}
            fields={[
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
                {key: 'bom_no', label: intl.formatMessage({id: 'erp.field.bom', defaultMessage: 'BOM'})},
                {key: 'qty', label: intl.formatMessage({id: 'erp.field.planned_qty', defaultMessage: 'Planned Qty'})},
                {key: 'produced_qty', label: intl.formatMessage({id: 'erp.field.produced_qty', defaultMessage: 'Produced Qty'})},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'planned_start_date', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), format: formatDate},
                {key: 'planned_end_date', label: intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'}), format: formatDate},
                {key: 'actual_start_date', label: intl.formatMessage({id: 'erp.field.actual_start', defaultMessage: 'Actual Start'}), format: formatDate},
                {key: 'actual_end_date', label: intl.formatMessage({id: 'erp.field.actual_end', defaultMessage: 'Actual End'}), format: formatDate},
                {key: 'sales_order', label: intl.formatMessage({id: 'erp.field.sales_order', defaultMessage: 'Sales Order'})},
                {key: 'wip_warehouse', label: intl.formatMessage({id: 'erp.field.wip_warehouse', defaultMessage: 'WIP Warehouse'})},
                {key: 'fg_warehouse', label: intl.formatMessage({id: 'erp.field.fg_warehouse', defaultMessage: 'Finished Goods Warehouse'})},
            ]}
            // 工序计划子表：operations 数组随工单明细一次返回（dataKey 直取）
            subLists={[{
                title: intl.formatMessage({id: 'erp.work_order.operations', defaultMessage: '工序计划'}),
                dataKey: 'operations',
                fields: [
                    {key: 'operation', label: intl.formatMessage({id: 'erp.job_card.field.operation', defaultMessage: '工序'})},
                    {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
                    {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                    {key: 'completed_qty', label: intl.formatMessage({id: 'erp.job_card.field.completed_qty', defaultMessage: '完成数量'}), format: (val: any) => val != null ? String(val) : '-'},
                    {key: 'planned_start_time', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), format: formatDateTime},
                    {key: 'planned_end_time', label: intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'}), format: formatDateTime},
                ],
            }]}
            // 开机单入口：工单上有关联单号时显示跳转按钮
            extraRender={(data: any, navigation: any) => {
                if (!data?.spinning_startup_record) {return null;}
                return (
                    <TouchableOpacity
                        style={styles.ssrEntryButton}
                        onPress={() => navigation.navigate('ErpSsrDetail', {name: data.spinning_startup_record})}
                        activeOpacity={0.7}
                    >
                        <Text style={styles.ssrEntryText}>
                            {`${intl.formatMessage({id: 'erp.ssr', defaultMessage: '开机单'})}: ${data.spinning_startup_record}`}
                        </Text>
                        <CompassIcon name='chevron-right' size={18} color='#FFFFFF'/>
                    </TouchableOpacity>
                );
            }}
            // 暂时隐藏编辑按钮（工单编辑功能待定，恢复改回 canEdit={true} 即可）
            canEdit={false}
            editScreen='ErpWorkOrderDetailForm'
        />
    );
};

// ─── Work Order Form ───

export const WorkOrderFormScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpFormScreen
            {...props}
            title={intl.formatMessage({id: 'erp.form.work_order', defaultMessage: 'Work Order'})}
            fields={[
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'}), required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.item_code', defaultMessage: 'Enter item code'})},
                {key: 'bom_no', label: intl.formatMessage({id: 'erp.field.bom', defaultMessage: 'BOM'}), required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.bom_no', defaultMessage: 'Enter BOM number'})},
                {key: 'qty', label: intl.formatMessage({id: 'erp.field.quantity', defaultMessage: 'Quantity'}), type: 'number', required: true, placeholder: intl.formatMessage({id: 'erp.placeholder.qty', defaultMessage: 'Enter quantity'})},
                {key: 'planned_start_date', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), required: true, placeholder: 'YYYY-MM-DD HH:MM'},
                {key: 'wip_warehouse', label: intl.formatMessage({id: 'erp.field.wip_warehouse', defaultMessage: 'WIP Warehouse'}), placeholder: intl.formatMessage({id: 'erp.placeholder.warehouse', defaultMessage: 'Warehouse name'})},
                {key: 'fg_warehouse', label: intl.formatMessage({id: 'erp.field.fg_warehouse', defaultMessage: 'Finished Goods Warehouse'}), placeholder: intl.formatMessage({id: 'erp.placeholder.warehouse', defaultMessage: 'Warehouse name'})},
            ]}
            createFn={createWorkOrder}
            updateFn={updateWorkOrder}
        />
    );
};

// ─── Project Detail ───

export const ProjectDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.project', defaultMessage: 'Project Detail'})}
            fetchDetailFn={fetchProjectDetail}
            fields={[
                {key: 'project_name', label: intl.formatMessage({id: 'erp.field.project_name', defaultMessage: 'Project Name'})},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'percent_complete', label: intl.formatMessage({id: 'erp.field.progress', defaultMessage: 'Progress'}), format: (val: any) => val != null ? `${val}%` : '-'},
                {key: 'priority', label: intl.formatMessage({id: 'erp.field.priority', defaultMessage: 'Priority'}), format: (val: any) => formatPriority(val, intl)},
                {key: 'expected_start_date', label: intl.formatMessage({id: 'erp.field.planned_start', defaultMessage: 'Planned Start'}), format: formatDate},
                {key: 'expected_end_date', label: intl.formatMessage({id: 'erp.field.planned_end', defaultMessage: 'Planned End'}), format: formatDate},
                {key: 'actual_start_date', label: intl.formatMessage({id: 'erp.field.actual_start', defaultMessage: 'Actual Start'}), format: formatDate},
                {key: 'actual_end_date', label: intl.formatMessage({id: 'erp.field.actual_end', defaultMessage: 'Actual End'}), format: formatDate},
                {key: 'customer', label: intl.formatMessage({id: 'erp.field.customer', defaultMessage: 'Customer'})},
                {key: 'department', label: intl.formatMessage({id: 'erp.field.department', defaultMessage: 'Department'})},
                {key: 'estimated_costing', label: intl.formatMessage({id: 'erp.field.budget', defaultMessage: 'Budget'})},
            ]}
            subLists={[{
                title: intl.formatMessage({id: 'erp.sublist.tasks', defaultMessage: 'Tasks'}),
                fetchFn: fetchProjectTasks,
                fields: [
                    {key: 'subject', label: intl.formatMessage({id: 'erp.field.task', defaultMessage: 'Task'})},
                    {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                    {key: 'progress', label: intl.formatMessage({id: 'erp.field.progress', defaultMessage: 'Progress'}), format: (val: any) => val != null ? `${val}%` : '-'},
                    {key: 'priority', label: intl.formatMessage({id: 'erp.field.priority', defaultMessage: 'Priority'}), format: (val: any) => formatPriority(val, intl)},
                    {key: 'exp_end_date', label: intl.formatMessage({id: 'erp.field.deadline', defaultMessage: 'Deadline'}), format: formatDate},
                ],
            }]}
        />
    );
};

// ─── Item Stock Detail ───

export const ItemStockScreen = (props: any) => {
    const intl = useIntl();
    const {itemCode, itemName} = props.route.params;

    const fetchItemStock = async (serverUrl: string, _name: string) => {
        return fetchStockBalances(serverUrl, [['item_code', '=', itemCode]]);
    };

    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.stock', defaultMessage: 'Stock Detail'})}
            route={{params: {name: itemCode}}}
            fetchDetailFn={async () => ({
                name: itemCode,
                item_name: itemName,
                item_code: itemCode,
            })}
            fields={[
                {key: 'item_name', label: intl.formatMessage({id: 'erp.field.item_name', defaultMessage: 'Item Name'})},
                {key: 'item_code', label: intl.formatMessage({id: 'erp.field.item_code', defaultMessage: 'Item Code'})},
            ]}
            subLists={[{
                title: intl.formatMessage({id: 'erp.sublist.warehouse_stock', defaultMessage: 'Stock by Warehouse'}),
                fetchFn: fetchItemStock,
                fields: [
                    {key: 'warehouse', label: intl.formatMessage({id: 'erp.field.warehouse', defaultMessage: 'Warehouse'})},
                    {key: 'actual_qty', label: intl.formatMessage({id: 'erp.field.actual_qty', defaultMessage: 'Actual Qty'}), format: (val: any) => val != null ? String(Number(val).toFixed(2)) : '0'},
                    {key: 'reserved_qty', label: intl.formatMessage({id: 'erp.field.reserved_qty', defaultMessage: 'Reserved'}), format: (val: any) => val != null ? String(Number(val).toFixed(2)) : '0'},
                    {key: 'projected_qty', label: intl.formatMessage({id: 'erp.field.projected_qty', defaultMessage: 'Projected'}), format: (val: any) => val != null ? String(Number(val).toFixed(2)) : '0'},
                ],
            }]}
        />
    );
};

// ─── Quality Inspection Detail ───

export const QualityInspectionDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.quality_inspection', defaultMessage: '质检详情'})}
            fetchDetailFn={fetchQualityInspectionDetail}
            fields={[
                {key: 'item_name', label: intl.formatMessage({id: 'erp.field.item_name', defaultMessage: 'Item Name'})},
                {key: 'item_code', label: intl.formatMessage({id: 'erp.field.item_code', defaultMessage: 'Item Code'})},
                {key: 'inspection_type', label: intl.formatMessage({id: 'erp.field.inspection_type', defaultMessage: 'Inspection Type'}), format: (val: any) => formatInspectionType(val, intl)},
                {key: 'report_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'reference_type', label: intl.formatMessage({id: 'erp.field.reference_type', defaultMessage: 'Reference Type'})},
                {key: 'reference_name', label: intl.formatMessage({id: 'erp.field.reference_name', defaultMessage: 'Reference Name'})},
                {key: 'sample_size', label: intl.formatMessage({id: 'erp.field.sample_size', defaultMessage: 'Sample Size'})},
                {key: 'inspected_by', label: intl.formatMessage({id: 'erp.field.inspected_by', defaultMessage: 'Inspected By'})},
                {key: 'remarks', label: intl.formatMessage({id: 'erp.field.remarks', defaultMessage: 'Remarks'})},
            ]}
        />
    );
};

// ─── Subcontracting Order Detail ───

export const SubcontractingDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.subcontracting', defaultMessage: '委外详情'})}
            fetchDetailFn={fetchSubcontractingOrderDetail}
            fields={[
                {key: 'supplier_name', label: intl.formatMessage({id: 'erp.field.supplier', defaultMessage: 'Supplier'})},
                {key: 'transaction_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
                {key: 'schedule_date', label: intl.formatMessage({id: 'erp.field.schedule_date', defaultMessage: 'Required By'}), format: formatDate},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'total_qty', label: intl.formatMessage({id: 'erp.field.total_qty', defaultMessage: 'Total Qty'})},
                {key: 'total', label: intl.formatMessage({id: 'erp.field.amount', defaultMessage: 'Amount'}), format: formatMoney},
                {key: 'per_received', label: intl.formatMessage({id: 'erp.field.received', defaultMessage: '% Received'}), format: (val: any) => val != null ? `${val}%` : '-'},
                {key: 'supplier_warehouse', label: intl.formatMessage({id: 'erp.field.supplier_warehouse', defaultMessage: 'Job Worker Warehouse'})},
            ]}
        />
    );
};

// ─── Spinning Startup Record Detail（生产开机单详情） ───

// 开机单生产阶段配色（statusKey=startup_phase，中文阶段）
const SSR_STATUS_COLORS: Record<string, string> = {
    '待上机': '#9ca3af',
    '上机中': '#3b82f6',
    '生产中': '#22c55e',
    '已完成': '#16a34a',
};

export const SpinningStartupRecordDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.ssr', defaultMessage: '开机单详情'})}
            fetchDetailFn={fetchSpinningStartupRecordDetail}
            statusKey='startup_phase'
            statusColors={SSR_STATUS_COLORS}
            fields={[
                {key: 'work_order', label: intl.formatMessage({id: 'erp.ssr.field.work_order', defaultMessage: '工单'})},
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
                {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
                {key: 'batch_no', label: intl.formatMessage({id: 'erp.ssr.field.batch_no', defaultMessage: '生产批次'})},
                {key: 'startup_date', label: intl.formatMessage({id: 'erp.ssr.field.startup_date', defaultMessage: '开机日期'}), format: formatDate},
                {key: 'attempt_count', label: intl.formatMessage({id: 'erp.ssr.field.attempt_count', defaultMessage: '尝试次数'})},
                {key: 'env_air_temp', label: intl.formatMessage({id: 'erp.ssr.field.env_air_temp', defaultMessage: '风温(°C)'})},
                {key: 'env_air_speed', label: intl.formatMessage({id: 'erp.ssr.field.env_air_speed', defaultMessage: '风速(m/s)'})},
                {key: 'env_check_result', label: intl.formatMessage({id: 'erp.ssr.field.env_check_result', defaultMessage: '环境检测结果'})},
                {key: 'oil_observation', label: intl.formatMessage({id: 'erp.ssr.field.oil_observation', defaultMessage: '油剂观察'})},
                {key: 'first_qc_count', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_count', defaultMessage: '质检轮次'})},
                {key: 'first_check_result', label: intl.formatMessage({id: 'erp.ssr.field.first_check_result', defaultMessage: '首检结果'})},
                {key: 'first_qc_inspection', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_inspection', defaultMessage: '首批质检单'})},
                {key: 'actual_mb_ratio', label: intl.formatMessage({id: 'erp.ssr.field.actual_mb_ratio', defaultMessage: '母粒添加比(%)'})},
                {key: 'actual_spin_temp_zone1', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone1', defaultMessage: '纺温一区(°C)'})},
                {key: 'actual_spin_temp_zone2', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone2', defaultMessage: '纺温二区(°C)'})},
                {key: 'actual_spin_temp_zone3', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_temp_zone3', defaultMessage: '纺温三区(°C)'})},
                {key: 'actual_spin_speed', label: intl.formatMessage({id: 'erp.ssr.field.actual_spin_speed', defaultMessage: '纺速(m/min)'})},
                {key: 'actual_roll_weight', label: intl.formatMessage({id: 'erp.ssr.field.actual_roll_weight', defaultMessage: '定重(kg)'})},
            ]}
            subLists={[
                {
                    title: intl.formatMessage({id: 'erp.ssr.sublist.attempts', defaultMessage: '上机尝试记录'}),
                    dataKey: 'attempt_logs',
                    fields: [
                        {key: 'attempt_no', label: intl.formatMessage({id: 'erp.ssr.field.attempt_no', defaultMessage: '序号'})},
                        {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '结果'})},
                        {key: 'duration', label: intl.formatMessage({id: 'erp.ssr.field.duration', defaultMessage: '耗时(分钟)'}), format: (val: any) => val != null ? String(val) : '-'},
                        {key: 'start_time', label: intl.formatMessage({id: 'erp.ssr.field.start_time', defaultMessage: '开始时间'}), format: formatDateTime},
                        {key: 'end_time', label: intl.formatMessage({id: 'erp.ssr.field.end_time', defaultMessage: '结束时间'}), format: formatDateTime},
                        {key: 'adjustment', label: intl.formatMessage({id: 'erp.ssr.field.adjustment', defaultMessage: '调整措施'})},
                        {key: 'report_note', label: intl.formatMessage({id: 'erp.ssr.field.report_note', defaultMessage: '汇报说明'})},
                    ],
                },
                {
                    title: intl.formatMessage({id: 'erp.ssr.sublist.ratio_logs', defaultMessage: '配比微调记录'}),
                    dataKey: 'ratio_logs',
                    fields: [
                        {key: 'item_code', label: intl.formatMessage({id: 'erp.field.item_code', defaultMessage: 'Item Code'})},
                        {key: 'std_ratio', label: intl.formatMessage({id: 'erp.ssr.field.std_ratio', defaultMessage: '标准比例(%)'}), format: (val: any) => val != null ? String(val) : '-'},
                        {key: 'actual_ratio', label: intl.formatMessage({id: 'erp.ssr.field.actual_ratio', defaultMessage: '实际比例(%)'}), format: (val: any) => val != null ? String(val) : '-'},
                        {key: 'reason', label: intl.formatMessage({id: 'erp.ssr.field.reason', defaultMessage: '微调原因'})},
                        {key: 'adjusted_by', label: intl.formatMessage({id: 'erp.ssr.field.adjusted_by', defaultMessage: '调整人'})},
                    ],
                },
                {
                    title: intl.formatMessage({id: 'erp.ssr.sublist.color_logs', defaultMessage: '对色记录'}),
                    dataKey: 'color_logs',
                    fields: [
                        {key: 'round_no', label: intl.formatMessage({id: 'erp.ssr.field.round_no', defaultMessage: '轮次'})},
                        {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '结果'})},
                        {key: 'colorist', label: intl.formatMessage({id: 'erp.ssr.field.colorist', defaultMessage: '对色人'})},
                        {key: 'match_time', label: intl.formatMessage({id: 'erp.ssr.field.match_time', defaultMessage: '对色时间'}), format: formatDateTime},
                        {key: 'notes', label: intl.formatMessage({id: 'erp.ssr.field.notes', defaultMessage: '备注'})},
                    ],
                },
                {
                    title: intl.formatMessage({id: 'erp.ssr.sublist.first_qc_logs', defaultMessage: '首批质检记录'}),
                    dataKey: 'first_qc_logs',
                    fields: [
                        {key: 'qc_round', label: intl.formatMessage({id: 'erp.ssr.field.qc_round', defaultMessage: '质检轮次'})},
                        {key: 'check_result', label: intl.formatMessage({id: 'erp.ssr.field.check_result', defaultMessage: '本轮结果'})},
                        {key: 'quality_inspection', label: intl.formatMessage({id: 'erp.ssr.field.first_qc_inspection', defaultMessage: '首批质检单'})},
                        {key: 'remarks', label: intl.formatMessage({id: 'erp.ssr.field.notes', defaultMessage: '备注'})},
                    ],
                },
                {
                    title: intl.formatMessage({id: 'erp.ssr.sublist.incident_logs', defaultMessage: '生产异常记录'}),
                    dataKey: 'incident_logs',
                    fields: [
                        {key: 'incident_type', label: intl.formatMessage({id: 'erp.ssr.field.incident_type', defaultMessage: '异常类型'})},
                        {key: 'result', label: intl.formatMessage({id: 'erp.field.result', defaultMessage: '处理结果'})},
                        {key: 'incident_time', label: intl.formatMessage({id: 'erp.ssr.field.incident_time', defaultMessage: '发生时间'}), format: formatDateTime},
                        {key: 'phenomenon', label: intl.formatMessage({id: 'erp.ssr.field.phenomenon', defaultMessage: '现象'})},
                        {key: 'action_taken', label: intl.formatMessage({id: 'erp.ssr.field.action_taken', defaultMessage: '处理措施'})},
                    ],
                },
            ]}
        />
    );
};

// ─── Job Card Detail（作业卡详情） ───

export const JobCardDetailScreen = (props: any) => {
    const intl = useIntl();
    return (
        <ErpDetailScreen
            {...props}
            title={intl.formatMessage({id: 'erp.detail.job_card', defaultMessage: '作业卡详情'})}
            fetchDetailFn={fetchJobCardDetail}
            fields={[
                {key: 'work_order', label: intl.formatMessage({id: 'erp.ssr.field.work_order', defaultMessage: '工单'})},
                {key: 'operation', label: intl.formatMessage({id: 'erp.job_card.field.operation', defaultMessage: '工序'})},
                {key: 'workstation', label: intl.formatMessage({id: 'erp.ssr.field.workstation', defaultMessage: '机台'})},
                {key: 'production_item', label: intl.formatMessage({id: 'erp.field.product', defaultMessage: 'Product'})},
                {key: 'status', label: intl.formatMessage({id: 'erp.field.status', defaultMessage: 'Status'}), format: (val: any) => formatOrderStatus(val, intl)},
                {key: 'for_quantity', label: intl.formatMessage({id: 'erp.field.planned_qty', defaultMessage: 'Planned Qty'}), format: (val: any) => val != null ? String(val) : '-'},
                {key: 'total_completed_qty', label: intl.formatMessage({id: 'erp.job_card.field.completed_qty', defaultMessage: '完成数量'}), format: (val: any) => val != null ? String(val) : '-'},
                {key: 'total_time_in_mins', label: intl.formatMessage({id: 'erp.job_card.field.total_time', defaultMessage: '总工时(分)'}), format: (val: any) => val != null ? String(val) : '-'},
                {key: 'posting_date', label: intl.formatMessage({id: 'erp.field.date', defaultMessage: 'Date'}), format: formatDate},
            ]}
            subLists={[{
                title: intl.formatMessage({id: 'erp.job_card.sublist.time_logs', defaultMessage: '工时记录'}),
                dataKey: 'time_logs',
                fields: [
                    {key: 'from_time', label: intl.formatMessage({id: 'erp.ssr.field.start_time', defaultMessage: '开始时间'}), format: formatDateTime},
                    {key: 'to_time', label: intl.formatMessage({id: 'erp.ssr.field.end_time', defaultMessage: '结束时间'}), format: formatDateTime},
                    {key: 'time_in_mins', label: intl.formatMessage({id: 'erp.ssr.field.duration', defaultMessage: '耗时(分钟)'}), format: (val: any) => val != null ? String(val) : '-'},
                    {key: 'completed_qty', label: intl.formatMessage({id: 'erp.job_card.field.completed_qty', defaultMessage: '完成数量'}), format: (val: any) => val != null ? String(val) : '-'},
                    {key: 'employee', label: intl.formatMessage({id: 'erp.job_card.field.employee', defaultMessage: '操作员'})},
                ],
            }]}
        />
    );
};
