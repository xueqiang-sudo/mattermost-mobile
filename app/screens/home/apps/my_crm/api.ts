// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人 CRM API — 数据源：frappe-sync 插件的 collab 代理（轻量团队共享 ERP 实例）。
// 客户/供应商/产品/订单/打样 存 collab site 的 Frappe（erpnext），按 mm_team 隔离；
// 移动端只带 Mattermost 会话 + 当前团队，凭据与归属过滤都在服务端。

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

export type CrmNote = {
    id: string;
    contact_id: string;
    text: string;
    created_by: string;
    created_at: number;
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
    remark?: string;
    created_at: number;
    updated_at: number;
};

export type CrmOrderFormData = {
    contact_id: string;
    order_no?: string;
    title: string;
    quantity: number;
    unit_price: number;
    amount: number;
    status: CrmOrderStatus;
    order_date: string;
    remark?: string;
};

export type CrmSampleStatus = 'pending' | 'quoted' | 'sampling' | 'shipped' | 'confirmed' | 'rework' | 'cancelled';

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

export type CrmSampleNote = {
    id: string;
    sample_id: string;
    text: string;
    created_by: string;
    created_at: number;
};

export type CrmSampleFormData = {
    contact_id: string;
    title: string;
    status: CrmSampleStatus;
    quantity: number;
    amount: number;
    expected_date?: string;
    remark?: string;
};

export type CrmProductAttribute = {
    label: string;
    value: string;
};

export type CrmPriceRecord = {
    price: number;
    at: number;
};

export type CrmProduct = {
    id: string;
    owner_user_id: string;
    name: string;
    category?: string;
    price: number;
    price_history?: CrmPriceRecord[];
    attributes?: CrmProductAttribute[];
    source_contact_id?: string;
    remark?: string;
    raw_text?: string;
    from_bot?: boolean;
    created_at: number;
    updated_at: number;
};

export type CrmProductFormData = {
    name: string;
    category?: string;
    price: number;
    attributes?: CrmProductAttribute[];
    source_contact_id?: string;
    remark?: string;
};

export type CrmLedgerDirection = 'income' | 'expense';

export type CrmLedgerEntry = {
    id: string;
    entry_date: string;
    direction: CrmLedgerDirection;
    amount: number;
    category?: string;
    counterparty?: string;
    remark?: string;
    raw_text?: string;
    from_bot?: boolean;
    created_at: number;
    updated_at: number;
};

export type CrmLedgerFormData = {
    entry_date: string;
    direction: CrmLedgerDirection;
    amount: number;
    category?: string;
    counterparty?: string;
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

/** 当前 Mattermost 团队（collab 隔离粒度，服务端校验成员身份） */
async function getTeamId(serverUrl: string): Promise<string> {
    const {database} = DatabaseManager.getServerDatabaseAndOperator(serverUrl);
    return getCurrentTeamId(database);
}

/** entity 名（customers/suppliers/...） */
function contactEntity(type: CrmContactType): string {
    return type === 'supplier' ? 'suppliers' : 'customers';
}

/** Frappe modified/creation（"YYYY-MM-DD HH:MM:SS"）→ 毫秒时间戳 */
function frappeTime(value: unknown): number {
    if (typeof value !== 'string' || !value) {
        return 0;
    }
    const ms = Date.parse(`${value.slice(0, 19).replace(' ', 'T')}+08:00`);
    return Number.isFinite(ms) ? ms : 0;
}

function parseJsonArray<T>(jsonText: string | undefined): T[] {
    if (!jsonText) {
        return [];
    }
    try {
        const arr = JSON.parse(jsonText);
        return Array.isArray(arr) ? arr : [];
    } catch {
        return [];
    }
}

// ── 联系人（客户/供应商） ──

type ContactDoc = {
    name: string;
    customer_name?: string;
    supplier_name?: string;
    mm_contact_name?: string;
    mm_phone?: string;
    mm_address?: string;
    mm_remark?: string;
    mm_team?: string;
    modified?: string;
    creation?: string;
};

function toCrmContact(doc: ContactDoc, type: CrmContactType): CrmContact {
    return {
        id: doc.name,
        owner_user_id: doc.mm_team || '',
        type,
        name: doc.customer_name || doc.supplier_name || doc.name,
        contact_name: doc.mm_contact_name || undefined,
        phone: doc.mm_phone || undefined,
        address: doc.mm_address || undefined,
        remark: doc.mm_remark || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function contactBody(teamId: string, type: CrmContactType, formData: CrmContactFormData) {
    return {
        team_id: teamId,
        [type === 'supplier' ? 'supplier_name' : 'customer_name']: formData.name.trim(),
        mm_contact_name: formData.contact_name?.trim() || '',
        mm_phone: formData.phone?.trim() || '',
        mm_address: formData.address?.trim() || '',
        mm_remark: formData.remark?.trim() || '',
    };
}

export async function fetchCrmContacts(serverUrl: string, type?: CrmContactType): Promise<CrmContact[]> {
    const teamId = await getTeamId(serverUrl);
    const entities = type ? [contactEntity(type)] : ['customers', 'suppliers'];
    const results = await Promise.all(entities.map(async (entity) => {
        const data = await apiFetch<{data?: ContactDoc[]}>(serverUrl, `${COLLAB_BASE}/${entity}?team_id=${teamId}`, {method: 'get'});
        return (data?.data || []).map((doc) => toCrmContact(doc, entity === 'suppliers' ? 'supplier' : 'customer'));
    }));
    return results.flat().sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmContact(serverUrl: string, formData: CrmContactFormData): Promise<CrmResult<CrmContact>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ContactDoc}>(serverUrl, `${COLLAB_BASE}/${contactEntity(formData.type)}`, {method: 'post', body: contactBody(teamId, formData.type, formData)});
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
        const data = await apiFetch<{data?: ContactDoc}>(serverUrl, `${COLLAB_BASE}/${contactEntity(formData.type)}/${encodeURIComponent(contactId)}`, {method: 'put', body: contactBody(teamId, formData.type, formData)});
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

// ── 联系人跟进记录 ──

type NoteDoc = {
    name: string;
    text: string;
    created_by?: string;
    creation?: string;
};

function toCrmNote(doc: NoteDoc, contactId: string): CrmNote {
    return {
        id: doc.name,
        contact_id: contactId,
        text: doc.text,
        created_by: doc.created_by || '',
        created_at: frappeTime(doc.creation),
    };
}

export async function fetchCrmNotes(serverUrl: string, contactId: string, type: CrmContactType = 'customer'): Promise<CrmNote[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: NoteDoc[]}>(serverUrl, `${COLLAB_BASE}/${contactEntity(type)}/${encodeURIComponent(contactId)}/notes?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map((doc) => toCrmNote(doc, contactId)).sort((a, b) => b.created_at - a.created_at);
}

export async function addCrmNote(serverUrl: string, contactId: string, text: string, type: CrmContactType = 'customer'): Promise<CrmResult<CrmNote>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: NoteDoc}>(serverUrl, `${COLLAB_BASE}/${contactEntity(type)}/${encodeURIComponent(contactId)}/notes?team_id=${teamId}`, {method: 'post', body: {text}});
        if (data?.data) {
            return {ok: true, data: toCrmNote(data.data, contactId)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// ── 订单 ──

type OrderDoc = {
    name: string;
    title: string;
    contact_type?: string;
    contact_name?: string;
    contact_link?: string;
    order_no?: string;
    quantity?: number;
    unit_price?: number;
    amount?: number;
    status?: string;
    order_date?: string;
    remark?: string;
    mm_team?: string;
    modified?: string;
    creation?: string;
};

function toCrmOrder(doc: OrderDoc): CrmOrder {
    return {
        id: doc.name,
        owner_user_id: doc.mm_team || '',
        contact_id: doc.contact_link || '',
        contact_name: doc.contact_name || '',
        contact_type: doc.contact_type === 'supplier' ? 'supplier' : 'customer',
        order_no: doc.order_no || undefined,
        title: doc.title,
        quantity: doc.quantity || 0,
        unit_price: doc.unit_price || 0,
        amount: doc.amount || 0,
        status: (doc.status || 'pending') as CrmOrderStatus,
        order_date: doc.order_date || '',
        remark: doc.remark || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function orderBody(teamId: string, formData: CrmOrderFormData) {
    return {
        team_id: teamId,
        title: formData.title.trim(),
        contact_link: formData.contact_id,
        order_no: formData.order_no?.trim() || '',
        quantity: formData.quantity || 0,
        unit_price: formData.unit_price || 0,
        amount: formData.amount || 0,
        status: formData.status,
        order_date: formData.order_date || '',
        remark: formData.remark?.trim() || '',
    };
}

export async function fetchCrmOrders(serverUrl: string): Promise<CrmOrder[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: OrderDoc[]}>(serverUrl, `${COLLAB_BASE}/orders?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmOrder).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmOrder(serverUrl: string, formData: CrmOrderFormData): Promise<CrmResult<CrmOrder>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: OrderDoc}>(serverUrl, `${COLLAB_BASE}/orders`, {method: 'post', body: orderBody(teamId, formData)});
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
        const data = await apiFetch<{data?: OrderDoc}>(serverUrl, `${COLLAB_BASE}/orders/${encodeURIComponent(orderId)}`, {method: 'put', body: orderBody(teamId, formData)});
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

// ── 打样 ──

type SampleDoc = {
    name: string;
    title: string;
    contact_name?: string;
    contact_link?: string;
    status?: string;
    quantity?: number;
    amount?: number;
    expected_date?: string;
    remark?: string;
    notes_json?: string;
    mm_team?: string;
    modified?: string;
    creation?: string;
};

function parseSampleNotes(jsonText: string | undefined, sampleId: string): CrmSampleNote[] {
    return parseJsonArray<{id: string; text: string; created_by?: string; created_at?: number}>(jsonText).map((n) => ({
        id: n.id,
        sample_id: sampleId,
        text: n.text,
        created_by: n.created_by || '',
        created_at: n.created_at || 0,
    }));
}

function toCrmSample(doc: SampleDoc): CrmSample {
    return {
        id: doc.name,
        owner_user_id: doc.mm_team || '',
        contact_id: doc.contact_link || '',
        contact_name: doc.contact_name || '',
        title: doc.title,
        status: (doc.status || 'pending') as CrmSampleStatus,
        quantity: doc.quantity || 0,
        amount: doc.amount || 0,
        expected_date: doc.expected_date || undefined,
        remark: doc.remark || undefined,
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function sampleBody(teamId: string, formData: CrmSampleFormData, notesJson?: string) {
    const body: Record<string, unknown> = {
        team_id: teamId,
        title: formData.title.trim(),
        contact_link: formData.contact_id,
        status: formData.status,
        quantity: formData.quantity || 0,
        amount: formData.amount || 0,
        expected_date: formData.expected_date || '',
        remark: formData.remark?.trim() || '',
    };
    if (notesJson !== undefined) {
        body.notes_json = notesJson;
    }
    return body;
}

export async function fetchCrmSamples(serverUrl: string): Promise<CrmSample[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: SampleDoc[]}>(serverUrl, `${COLLAB_BASE}/samples?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmSample).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmSample(serverUrl: string, formData: CrmSampleFormData): Promise<CrmResult<CrmSample>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: SampleDoc}>(serverUrl, `${COLLAB_BASE}/samples`, {method: 'post', body: sampleBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmSample(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmSample(serverUrl: string, sampleId: string, formData: CrmSampleFormData, notes?: CrmSampleNote[]): Promise<CrmResult<CrmSample>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const notesJson = notes === undefined ? undefined : JSON.stringify(notes.map(({id, text, created_by, created_at}) => ({id, text, created_by, created_at})));
        const data = await apiFetch<{data?: SampleDoc}>(serverUrl, `${COLLAB_BASE}/samples/${encodeURIComponent(sampleId)}`, {method: 'put', body: sampleBody(teamId, formData, notesJson)});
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

export async function fetchCrmSampleNotes(serverUrl: string, sampleId: string): Promise<CrmSampleNote[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: SampleDoc[]}>(serverUrl, `${COLLAB_BASE}/samples?team_id=${teamId}`, {method: 'get'});
    const doc = (data?.data || []).find((d) => d.name === sampleId);
    return parseSampleNotes(doc?.notes_json, sampleId).sort((a, b) => b.created_at - a.created_at);
}

export async function addCrmSampleNote(serverUrl: string, sampleId: string, text: string): Promise<CrmResult<CrmSampleNote>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: SampleDoc[]}>(serverUrl, `${COLLAB_BASE}/samples?team_id=${teamId}`, {method: 'get'});
        const doc = (data?.data || []).find((d) => d.name === sampleId);
        if (!doc) {
            return {ok: false, error: 'sample not found'};
        }
        const notes = parseSampleNotes(doc.notes_json, sampleId);
        const note: CrmSampleNote = {
            id: `note-${Date.now()}`,
            sample_id: sampleId,
            text,
            created_by: '',
            created_at: Date.now(),
        };
        notes.push(note);
        const formData: CrmSampleFormData = {
            contact_id: doc.contact_link || '',
            title: doc.title,
            status: (doc.status || 'pending') as CrmSampleStatus,
            quantity: doc.quantity || 0,
            amount: doc.amount || 0,
            expected_date: doc.expected_date || '',
            remark: doc.remark || '',
        };
        const result = await updateCrmSample(serverUrl, sampleId, formData, notes);
        if (result.ok) {
            return {ok: true, data: note};
        }
        return {ok: false, error: result.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

// ── 产品 ──

type ProductDoc = {
    name: string;
    category?: string;
    price?: number;
    price_history_json?: string;
    attributes_json?: string;
    source_contact?: string;
    remark?: string;
    raw_text?: string;
    from_bot?: number | boolean;
    mm_team?: string;
    modified?: string;
    creation?: string;
};

function toCrmProduct(doc: ProductDoc): CrmProduct {
    return {
        id: doc.name,
        owner_user_id: doc.mm_team || '',
        name: doc.name,
        category: doc.category || undefined,
        price: doc.price || 0,
        price_history: parseJsonArray<CrmPriceRecord>(doc.price_history_json),
        attributes: parseJsonArray<CrmProductAttribute>(doc.attributes_json),
        source_contact_id: doc.source_contact || undefined,
        remark: doc.remark || undefined,
        raw_text: doc.raw_text || undefined,
        from_bot: Boolean(doc.from_bot),
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function productBody(teamId: string, formData: CrmProductFormData, priceHistory?: CrmPriceRecord[]) {
    const body: Record<string, unknown> = {
        team_id: teamId,
        name: formData.name.trim(),
        category: formData.category?.trim() || '',
        price: formData.price || 0,
        attributes_json: JSON.stringify(formData.attributes || []),
        source_contact: formData.source_contact_id || '',
        remark: formData.remark?.trim() || '',
    };
    if (priceHistory !== undefined) {
        body.price_history_json = JSON.stringify(priceHistory);
    }
    return body;
}

export async function fetchCrmProducts(serverUrl: string): Promise<CrmProduct[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: ProductDoc[]}>(serverUrl, `${COLLAB_BASE}/products?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmProduct).sort((a, b) => b.updated_at - a.updated_at);
}

export async function createCrmProduct(serverUrl: string, formData: CrmProductFormData): Promise<CrmResult<CrmProduct>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ProductDoc}>(serverUrl, `${COLLAB_BASE}/products`, {method: 'post', body: productBody(teamId, formData)});
        if (data?.data) {
            return {ok: true, data: toCrmProduct(data.data)};
        }
        return {ok: false};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmProduct(serverUrl: string, productId: string, formData: CrmProductFormData, priceHistory?: CrmPriceRecord[]): Promise<CrmResult<CrmProduct>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: ProductDoc}>(serverUrl, `${COLLAB_BASE}/products/${encodeURIComponent(productId)}`, {method: 'put', body: productBody(teamId, formData, priceHistory)});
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

// ── 流水账 ──

type LedgerDoc = {
    name: string;
    entry_date?: string;
    direction?: string;
    amount?: number;
    category?: string;
    counterparty?: string;
    remark?: string;
    raw_text?: string;
    from_bot?: number | boolean;
    mm_team?: string;
    modified?: string;
    creation?: string;
};

function toCrmLedgerEntry(doc: LedgerDoc): CrmLedgerEntry {
    return {
        id: doc.name,
        entry_date: doc.entry_date || '',
        direction: doc.direction === 'income' ? 'income' : 'expense',
        amount: doc.amount || 0,
        category: doc.category || undefined,
        counterparty: doc.counterparty || undefined,
        remark: doc.remark || undefined,
        raw_text: doc.raw_text || undefined,
        from_bot: Boolean(doc.from_bot),
        created_at: frappeTime(doc.creation),
        updated_at: frappeTime(doc.modified),
    };
}

function ledgerBody(teamId: string, formData: CrmLedgerFormData) {
    return {
        team_id: teamId,
        entry_date: formData.entry_date,
        direction: formData.direction,
        amount: formData.amount,
        category: formData.category?.trim() || '',
        counterparty: formData.counterparty?.trim() || '',
        remark: formData.remark?.trim() || '',
    };
}

export async function fetchCrmLedger(serverUrl: string): Promise<CrmLedgerEntry[]> {
    const teamId = await getTeamId(serverUrl);
    const data = await apiFetch<{data?: LedgerDoc[]}>(serverUrl, `${COLLAB_BASE}/ledger?team_id=${teamId}`, {method: 'get'});
    return (data?.data || []).map(toCrmLedgerEntry);
}

export async function createCrmLedgerEntry(serverUrl: string, formData: CrmLedgerFormData): Promise<CrmResult<CrmLedgerEntry>> {
    try {
        const teamId = await getTeamId(serverUrl);
        const data = await apiFetch<{data?: LedgerDoc}>(serverUrl, `${COLLAB_BASE}/ledger`, {method: 'post', body: ledgerBody(teamId, formData)});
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
        const data = await apiFetch<{data?: LedgerDoc}>(serverUrl, `${COLLAB_BASE}/ledger/${encodeURIComponent(entryId)}`, {method: 'put', body: ledgerBody(teamId, formData)});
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
