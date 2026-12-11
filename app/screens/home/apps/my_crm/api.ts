// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人 CRM API — 数据源：frappe-sync 的 collab 代理（轻量团队共享 ERP 实例）。
// 数据存 collab site 的标准 doctype（Customer/Supplier/Item/Sales Order/
// Project/Payment Entry），通过 MM Ownership 映射表做团队隔离，标准表零改动。

import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {getCurrentTeamId} from '@queries/servers/system';

export type CrmContactType = 'customer' | 'supplier';

export type CrmContact = {
    id: string;
    owner_user_id: string;
    type: CrmContactType;
    name: string;
    contact_name?: string;
    phone?: string;
    address?: string;
    remark?: string;
    created_at: number;
    updated_at: number;
};

export type CrmContactFormData = {
    type: CrmContactType;
    name: string;
    contact_name?: string;
    phone?: string;
    address?: string;
    remark?: string;
};

export type CrmOrderStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export type CrmOrder = {
    id: string;
    owner_user_id: string;
    contact_id: string;
    contact_name: string;
    contact_type: CrmContactType;
    order_no?: string;
    title: string;
    quantity: number;
    unit_price: number;
    amount: number;
    status: CrmOrderStatus;
    order_date: string;

    /** 明细单位 / 出货日期（列表接口回传，编辑回显用） */
    uom?: string;
    delivery_date?: string;
    remark?: string;
    created_at: number;
    updated_at: number;
};

export type CrmOrderFormData = {
    contact_id: string;
    title: string;
    quantity: number;
    unit_price: number;
    uom?: string;
    status: CrmOrderStatus;
    order_date: string;

    /** 出货日期（ERPNext SO 必填：header 级填充并自动下发到明细行） */
    delivery_date?: string;
    remark?: string;
};

/** 打样状态（两态，对齐 ERPNext Project.status：Open=进行中 / Completed=已完成；
 *  cancelled 仅在读旧数据时可能出现，表单不可选） */
export type CrmSampleStatus = 'in_progress' | 'completed' | 'cancelled';

export type CrmSample = {
    id: string;
    owner_user_id: string;
    contact_id: string;
    contact_name: string;
    title: string;
    status: CrmSampleStatus;
    quantity: number;
    amount: number;
    expected_date?: string;
    remark?: string;
    created_at: number;
    updated_at: number;
};

export type CrmSampleFormData = {
    contact_id: string;
    contact_name?: string;
    title: string;
    status: CrmSampleStatus;
    quantity: number;
    amount: number;
    expected_date?: string;
    remark?: string;
};

export type CrmProduct = {
    id: string;
    owner_user_id: string;
    name: string;
    category?: string;
    uom?: string;
    price: number;
    attributes?: Array<{label: string; value: string}>;
    remark?: string;
    from_bot?: boolean;
    created_at: number;
    updated_at: number;
};

export type CrmProductFormData = {
    name: string;
    category?: string;
    uom?: string;
    price: number;
    attributes?: Array<{label: string; value: string}>;
    remark?: string;
};

export type CrmLedgerDirection = 'income' | 'expense';

/** 流水往来方类型：客户/供应商走 ERP 标准 party（可对账）；其他为自由文本 */
export type CrmLedgerPartyType = 'customer' | 'supplier' | 'other';

export type CrmLedgerEntry = {
    id: string;
    entry_date: string;
    direction: CrmLedgerDirection;
    amount: number;
    category?: string;
    counterparty_type?: CrmLedgerPartyType;

    /** 客户/供应商：文档名（编辑回选用）；其他：无 */
    counterparty_id?: string;

    /** 展示名（party_name 或自由文本） */
    counterparty?: string;
    remark?: string;
    from_bot?: boolean;
    created_at: number;
    updated_at: number;
};

export type CrmLedgerFormData = {
    entry_date: string;
    direction: CrmLedgerDirection;
    amount: number;
    counterparty_type?: CrmLedgerPartyType;

    /** 客户/供应商：联系人文档名 */
    counterparty_id?: string;

    /** 其他：自由文本名称 */
    counterparty_name?: string;
    remark?: string;
};

export type CrmResult<T> = {ok: boolean; data?: T; error?: string};

const COLLAB_BASE = '/plugins/com.mattermost.frappe-sync/api/collab';

async function apiFetch<T>(serverUrl: string, path: string, options: {method: string; body?: unknown}): Promise<T> {
    const client = NetworkManager.getClient(serverUrl);
    return client.doFetch(path, {
        method: options.method,
        ...(options.body === undefined ? {} : {body: options.body as any}),
    }) as T;
}

async function getTeamId(serverUrl: string): Promise<string> {
    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
    return getCurrentTeamId(database);
}

function contactEntity(type: CrmContactType): string {
    return type === 'supplier' ? 'suppliers' : 'customers';
}

function frappeTime(value: unknown): number {
    if (typeof value !== 'string' || !value) {
        return 0;
    }
    const ms = Date.parse(`${value.slice(0, 19).replace(' ', 'T')}+08:00`);
    return Number.isFinite(ms) ? ms : 0;
}

// ── 联系人（Customer/Supplier 标准 doctype） ──

type CustomerDoc = {
    name: string;
    customer_name?: string;
    supplier_name?: string;
    disabled?: number | boolean;
    mm_contact_name?: string;
    mm_phone?: string;
    mm_address?: string;
    mm_remark?: string;
    modified?: string;
    creation?: string;
};

function toCrmContact(doc: CustomerDoc, type: CrmContactType): CrmContact {
    return {
        id: doc.name,
        owner_user_id: '',
        type,
        name: doc.customer_name || doc.supplier_name || doc.name,
        contact_name: doc.mm_contact_name || '',
        phone: doc.mm_phone || '',
        address: doc.mm_address || '',
        remark: doc.mm_remark || '',
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

export async function fetchCrmContacts(serverUrl: string, type?: CrmContactType): Promise<CrmContact[]> {
    const teamId = await getTeamId(serverUrl);
    const entities = type ? [contactEntity(type)] : ['customers', 'suppliers'];
    const results = await Promise.all(entities.map(async (entity) => {
        const data = await apiFetch<{data?: CustomerDoc[]}>(serverUrl, `${COLLAB_BASE}/${entity}?team_id=${teamId}`, {method: 'get'});
        return (data?.data || []).map((doc) => toCrmContact(doc, entity === 'suppliers' ? 'supplier' : 'customer'));
    }));
    return results.flat().sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmContact(serverUrl: string, formData: CrmContactFormData): Promise<CrmResult<CrmContact>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const entity = contactEntity(formData.type);
        const nameField = formData.type === 'supplier' ? 'supplier_name' : 'customer_name';
        const data = await apiFetch<{data?: CustomerDoc}>(serverUrl, `${COLLAB_BASE}/${entity}`, {method: 'post', body: {
            team_id: teamId,
            [nameField]: formData.name.trim(),
            mm_contact_name: formData.contact_name?.trim() || '',
            mm_phone: formData.phone?.trim() || '',
            mm_address: formData.address?.trim() || '',
            mm_remark: formData.remark?.trim() || '',
        }});
        if (data?.data) {
            return {ok: true, data: toCrmContact(data.data, formData.type)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmContact(serverUrl: string, contactId: string, formData: CrmContactFormData): Promise<CrmResult<CrmContact>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const entity = contactEntity(formData.type);
        const nameField = formData.type === 'supplier' ? 'supplier_name' : 'customer_name';
        const data = await apiFetch<{data?: CustomerDoc}>(serverUrl, `${COLLAB_BASE}/${entity}/${encodeURIComponent(contactId)}`, {method: 'put', body: {
            team_id: teamId,
            [nameField]: formData.name.trim(),
            mm_contact_name: formData.contact_name?.trim() || '',
            mm_phone: formData.phone?.trim() || '',
            mm_address: formData.address?.trim() || '',
            mm_remark: formData.remark?.trim() || '',
        }});
        if (data?.data) {
            return {ok: true, data: toCrmContact(data.data, formData.type)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmContact(serverUrl: string, type: CrmContactType, contactId: string): Promise<CrmResult<undefined>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{ok?: boolean}>(serverUrl, `${COLLAB_BASE}/${contactEntity(type)}/${encodeURIComponent(contactId)}?team_id=${teamId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// ── 联系人跟进记录（一期不做，返回空） ──

export type CrmNote = {
    id: string;
    contact_id: string;
    text: string;
    created_by: string;
    created_at: number;
};

export async function fetchCrmNotes(): Promise<CrmNote[]> {
    return [];
}

export async function addCrmNote(): Promise<CrmResult<CrmNote>> {
    return {ok: false, error: '一期不支持跟进记录'};
}

// ── 订单（Sales Order 标准 doctype） ──

type SalesOrderDoc = {
    name: string;
    customer?: string;
    customer_name?: string;
    transaction_date?: string;
    delivery_date?: string;
    status?: string;
    mm_order_status?: string;
    total?: number;
    items?: Array<{
        item_name?: string;
        description?: string;
        qty?: number;
        rate?: number;
        uom?: string;
        amount?: number;
    }>;
    modified?: string;
    creation?: string;
};

function toCrmOrder(doc: SalesOrderDoc): CrmOrder {
    const first = doc.items?.[0];
    return {
        id: doc.name,
        owner_user_id: '',
        contact_id: doc.customer || '',
        contact_name: doc.customer_name || doc.customer || '',
        contact_type: 'customer',
        order_no: doc.name,
        title: first?.item_name || first?.description || doc.name,
        quantity: first?.qty || 0,
        unit_price: first?.rate || 0,
        amount: doc.total || first?.amount || 0,

        // 三态：mm_order_status 自定义字段（未标注的旧单一律算进行中）
        status: doc.mm_order_status === 'completed' || doc.mm_order_status === 'cancelled' ?
            doc.mm_order_status :
            'in_progress',
        order_date: doc.transaction_date || '',
        uom: first?.uom || undefined,
        delivery_date: doc.delivery_date || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function orderBody(teamId: string, formData: CrmOrderFormData) {
    // status 落在 mm_order_status 自定义字段（ERP status 是只读的，由单据流程重算）；
    // amount 不传：ERP 侧按 数量×单价 计算；
    // delivery_date 是 SO 必填（validate_delivery_date），header 级传值 ERP 会自动
    // 填充到所有明细行，缺省兜底=下单日期
    return {
        team_id: teamId,
        customer: formData.contact_id,
        transaction_date: formData.order_date,
        delivery_date: formData.delivery_date?.trim() || formData.order_date,
        mm_order_status: formData.status,
        items: [{
            item_name: formData.title,
            description: formData.remark || '',
            qty: formData.quantity || 0,
            rate: formData.unit_price || 0,
            ...(formData.uom?.trim() ? {uom: formData.uom.trim()} : {}),
        }],
    };
}

export async function fetchCrmOrders(serverUrl: string): Promise<CrmOrder[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: SalesOrderDoc[]}>(serverUrl, `${COLLAB_BASE}/orders?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmOrder).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmOrder(serverUrl: string, formData: CrmOrderFormData): Promise<CrmResult<CrmOrder>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: SalesOrderDoc}>(serverUrl, `${COLLAB_BASE}/orders`, {method: 'post', body: orderBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmOrder(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmOrder(serverUrl: string, orderId: string, formData: CrmOrderFormData): Promise<CrmResult<CrmOrder>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: SalesOrderDoc}>(serverUrl, `${COLLAB_BASE}/orders/${encodeURIComponent(orderId)}`, {method: 'put', body: orderBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmOrder(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmOrder(serverUrl: string, orderId: string): Promise<CrmResult<undefined>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{ok?: boolean}>(serverUrl, `${COLLAB_BASE}/orders/${encodeURIComponent(orderId)}?team_id=${teamId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// ── 打样（Project 标准 doctype） ──

type ProjectDoc = {
    name: string;
    project_name?: string;
    status?: string;
    priority?: string;
    expected_start_date?: string;
    expected_end_date?: string;
    mm_customer?: string;
    mm_qty?: number;
    mm_amount?: number;
    mm_remark?: string;
    modified?: string;
    creation?: string;
};

const SAMPLE_STATUS_MAP: Record<string, CrmSampleStatus> = {
    'Open': 'in_progress',
    'In Progress': 'in_progress', // 历史数据可能存过非标准值，读侧兜底
    'Completed': 'completed',
    'Cancelled': 'cancelled',
};

function toCrmSample(doc: ProjectDoc): CrmSample {
    return {
        id: doc.name,
        owner_user_id: '',
        contact_id: '',
        contact_name: doc.mm_customer || '',
        title: doc.project_name || doc.name,
        status: SAMPLE_STATUS_MAP[doc.status || ''] || 'in_progress',
        quantity: doc.mm_qty || 0,
        amount: doc.mm_amount || 0,
        expected_date: doc.expected_end_date || undefined,
        remark: doc.mm_remark || '',
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

// fromCrmSampleStatus 打样状态（mobile 两态枚举）→ ERPNext Project.status。
// Project 的合法 Select 值只有 Open / Completed / Cancelled（无 "In Progress"）。
function fromCrmSampleStatus(status: CrmSampleStatus): string {
    switch (status) {
        case 'completed':
            return 'Completed';
        case 'cancelled':
            return 'Cancelled';
        default:
            return 'Open';
    }
}

function sampleBody(teamId: string, formData: CrmSampleFormData) {
    return {
        team_id: teamId,
        project_name: formData.title.trim(),
        status: fromCrmSampleStatus(formData.status),
        expected_end_date: formData.expected_date || '',
        mm_customer: formData.contact_name?.trim() || '',
        mm_qty: formData.quantity || 0,
        mm_amount: formData.amount || 0,
        mm_remark: formData.remark?.trim() || '',
    };
}

export async function fetchCrmSamples(serverUrl: string): Promise<CrmSample[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: ProjectDoc[]}>(serverUrl, `${COLLAB_BASE}/samples?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmSample).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmSample(serverUrl: string, formData: CrmSampleFormData): Promise<CrmResult<CrmSample>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ProjectDoc}>(serverUrl, `${COLLAB_BASE}/samples`, {method: 'post', body: sampleBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmSample(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmSample(serverUrl: string, sampleId: string, formData: CrmSampleFormData): Promise<CrmResult<CrmSample>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ProjectDoc}>(serverUrl, `${COLLAB_BASE}/samples/${encodeURIComponent(sampleId)}`, {method: 'put', body: sampleBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmSample(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmSample(serverUrl: string, sampleId: string): Promise<CrmResult<undefined>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{ok?: boolean}>(serverUrl, `${COLLAB_BASE}/samples/${encodeURIComponent(sampleId)}?team_id=${teamId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// 打样跟进记录（一期不做）
export type CrmSampleNote = {id: string; sample_id: string; text: string; created_by: string; created_at: number};

export async function fetchCrmSampleNotes(): Promise<CrmSampleNote[]> {
    return [];
}

export async function addCrmSampleNote(): Promise<CrmResult<CrmSampleNote>> {
    return {ok: false, error: '一期不支持跟进记录'};
}

// ── 产品（Item 标准 doctype） ──

type ItemDoc = {
    name: string;
    item_name?: string;
    item_group?: string;
    stock_uom?: string;
    standard_rate?: number;
    description?: string;
    disabled?: number | boolean;
    modified?: string;
    creation?: string;
};

function parseDescription(desc?: string): Array<{label: string; value: string}> {
    if (!desc) {
        return [];
    }
    const attrs: Array<{label: string; value: string}> = [];
    for (const line of desc.split('\n')) {
        const idx = line.indexOf(': ');
        if (idx > 0 && !line.startsWith('原文:')) {
            attrs.push({label: line.slice(0, idx).trim(), value: line.slice(idx + 2).trim()});
        }
    }
    return attrs;
}

function toCrmProduct(doc: ItemDoc): CrmProduct {
    return {
        id: doc.name,
        owner_user_id: '',
        name: doc.item_name || doc.name,
        category: doc.item_group || undefined,
        uom: doc.stock_uom || undefined,
        price: doc.standard_rate || 0,
        attributes: parseDescription(doc.description),
        remark: doc.description || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function attrsToDescription(attrs?: Array<{label: string; value: string}>): string {
    if (!attrs || attrs.length === 0) {
        return '';
    }
    return attrs.map((a) => `${a.label}: ${a.value}`).join('\n');
}

function productBody(teamId: string, formData: CrmProductFormData) {
    // item_code 不传（机器人入库同款策略）：ERP 定制 autoname 自动生成顺序编码，品名放 item_name
    return {
        team_id: teamId,
        item_name: formData.name.trim(),
        item_group: formData.category?.trim() || 'All Item Groups',
        stock_uom: formData.uom?.trim() || '',
        standard_rate: formData.price || 0,
        description: attrsToDescription(formData.attributes) || formData.remark || '',
    };
}

export async function fetchCrmProducts(serverUrl: string): Promise<CrmProduct[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: ItemDoc[]}>(serverUrl, `${COLLAB_BASE}/products?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmProduct).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmProduct(serverUrl: string, formData: CrmProductFormData): Promise<CrmResult<CrmProduct>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ItemDoc}>(serverUrl, `${COLLAB_BASE}/products`, {method: 'post', body: productBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmProduct(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmProduct(serverUrl: string, productId: string, formData: CrmProductFormData): Promise<CrmResult<CrmProduct>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ItemDoc}>(serverUrl, `${COLLAB_BASE}/products/${encodeURIComponent(productId)}`, {method: 'put', body: productBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmProduct(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmProduct(serverUrl: string, productId: string): Promise<CrmResult<undefined>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{ok?: boolean}>(serverUrl, `${COLLAB_BASE}/products/${encodeURIComponent(productId)}?team_id=${teamId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// ── 流水账（Payment Entry 标准 doctype） ──

type PaymentEntryDoc = {
    name: string;
    payment_type?: string; // Receive / Pay
    posting_date?: string;
    paid_amount?: number;
    received_amount?: number;
    party?: string;
    party_name?: string;
    party_type?: string;
    mm_ledger_category?: string;
    mm_counterparty?: string;
    mode_of_payment?: string;
    remarks?: string;
    modified?: string;
    creation?: string;
};

function ledgerPartyType(partyType?: string): CrmLedgerPartyType {
    if (partyType === 'Supplier') {
        return 'supplier';
    }
    if (partyType === 'Customer') {
        return 'customer';
    }
    return 'other';
}

function toCrmLedgerEntry(doc: PaymentEntryDoc): CrmLedgerEntry {
    const partyType = ledgerPartyType(doc.party_type);
    return {
        id: doc.name,
        entry_date: doc.posting_date || '',
        direction: doc.payment_type === 'Receive' ? 'income' : 'expense',
        amount: doc.paid_amount || doc.received_amount || 0,

        // 兼容旧数据：旧记录分类错位存于 mode_of_payment
        category: doc.mm_ledger_category || doc.mode_of_payment || undefined,
        counterparty_type: partyType,
        counterparty_id: partyType === 'other' ? undefined : doc.party || undefined,
        counterparty: doc.mm_counterparty || doc.party_name || doc.party || undefined,
        remark: doc.remarks || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function ledgerBody(teamId: string, formData: CrmLedgerFormData) {
    // 客户/供应商 → 标准 party/party_type（Link，真正落 ERP 往来）；其他 → mm_counterparty 自由文本
    const linked = formData.counterparty_type === 'customer' || formData.counterparty_type === 'supplier';
    return {
        team_id: teamId,
        payment_type: formData.direction === 'income' ? 'Receive' : 'Pay',
        posting_date: formData.entry_date,
        paid_amount: formData.amount,
        received_amount: formData.amount,
        ...(linked && formData.counterparty_id ? {
            party_type: formData.counterparty_type === 'supplier' ? 'Supplier' : 'Customer',
            party: formData.counterparty_id,
        } : {}),
        ...(!linked && formData.counterparty_name?.trim() ? {mm_counterparty: formData.counterparty_name.trim()} : {}),
        remarks: formData.remark?.trim() || '',
    };
}

export async function fetchCrmLedger(serverUrl: string): Promise<CrmLedgerEntry[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: PaymentEntryDoc[]}>(serverUrl, `${COLLAB_BASE}/ledger?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmLedgerEntry);
}

export async function createCrmLedgerEntry(serverUrl: string, formData: CrmLedgerFormData): Promise<CrmResult<CrmLedgerEntry>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: PaymentEntryDoc}>(serverUrl, `${COLLAB_BASE}/ledger`, {method: 'post', body: ledgerBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmLedgerEntry(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmLedgerEntry(serverUrl: string, entryId: string, formData: CrmLedgerFormData): Promise<CrmResult<CrmLedgerEntry>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: PaymentEntryDoc}>(serverUrl, `${COLLAB_BASE}/ledger/${encodeURIComponent(entryId)}`, {method: 'put', body: ledgerBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmLedgerEntry(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmLedgerEntry(serverUrl: string, entryId: string): Promise<CrmResult<undefined>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{ok?: boolean}>(serverUrl, `${COLLAB_BASE}/ledger/${encodeURIComponent(entryId)}?team_id=${teamId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}
