// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

// 个人客户/供应商台账 API（独立 my-crm 插件，数据按用户隔离存储在服务器 KV）

import NetworkManager from '@managers/network_manager';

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

export type CrmResult<T> = {ok: boolean; data?: T; error?: string};

const BASE = '/plugins/com.mattermost.my-crm/api/contacts';

async function apiFetch<T>(serverUrl: string, path: string, options: {method: string; body?: unknown}): Promise<T> {
    const client = NetworkManager.getClient(serverUrl);
    return client.doFetch(path, {
        method: options.method,
        ...(options.body === undefined ? {} : {body: options.body as any}),
    }) as T;
}

/** 我的联系人列表（type 可选过滤客户/供应商，最近更新在前） */
export async function fetchCrmContacts(serverUrl: string, type?: CrmContactType): Promise<CrmContact[]> {
    const query = type ? `?type=${type}` : '';
    const data = await apiFetch<{ok: boolean; contacts?: CrmContact[]}>(serverUrl, `${BASE}${query}`, {method: 'get'});
    return data?.contacts || [];
}

export async function createCrmContact(serverUrl: string, formData: CrmContactFormData): Promise<CrmResult<CrmContact>> {
    try {
        const data = await apiFetch<{ok: boolean; contact?: CrmContact; error?: string}>(serverUrl, BASE, {method: 'post', body: formData});
        if (data?.ok && data.contact) {
            return {ok: true, data: data.contact};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmContact(serverUrl: string, contactId: string, formData: CrmContactFormData): Promise<CrmResult<CrmContact>> {
    try {
        const data = await apiFetch<{ok: boolean; contact?: CrmContact; error?: string}>(serverUrl, `${BASE}/${contactId}`, {method: 'put', body: formData});
        if (data?.ok && data.contact) {
            return {ok: true, data: data.contact};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmContact(serverUrl: string, contactId: string): Promise<CrmResult<undefined>> {
    try {
        const data = await apiFetch<{ok: boolean; error?: string}>(serverUrl, `${BASE}/${contactId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

/** 跟进记录（时间倒序） */
export async function fetchCrmNotes(serverUrl: string, contactId: string): Promise<CrmNote[]> {
    const data = await apiFetch<{ok: boolean; notes?: CrmNote[]}>(serverUrl, `${BASE}/${contactId}/notes`, {method: 'get'});
    return data?.notes || [];
}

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

const ORDERS_BASE = '/plugins/com.mattermost.my-crm/api/orders';

/** 我的订单列表（时间倒序；可按状态/联系人过滤） */
export async function fetchCrmOrders(serverUrl: string, filters?: {status?: CrmOrderStatus; contact_id?: string}): Promise<CrmOrder[]> {
    const query = new URLSearchParams();
    if (filters?.status) {
        query.set('status', filters.status);
    }
    if (filters?.contact_id) {
        query.set('contact_id', filters.contact_id);
    }
    const qs = query.toString();
    const data = await apiFetch<{ok: boolean; orders?: CrmOrder[]}>(serverUrl, `${ORDERS_BASE}${qs ? `?${qs}` : ''}`, {method: 'get'});
    return data?.orders || [];
}

export async function createCrmOrder(serverUrl: string, formData: CrmOrderFormData): Promise<CrmResult<CrmOrder>> {
    try {
        const data = await apiFetch<{ok: boolean; order?: CrmOrder; error?: string}>(serverUrl, ORDERS_BASE, {method: 'post', body: formData});
        if (data?.ok && data.order) {
            return {ok: true, data: data.order};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmOrder(serverUrl: string, orderId: string, formData: CrmOrderFormData): Promise<CrmResult<CrmOrder>> {
    try {
        const data = await apiFetch<{ok: boolean; order?: CrmOrder; error?: string}>(serverUrl, `${ORDERS_BASE}/${orderId}`, {method: 'put', body: formData});
        if (data?.ok && data.order) {
            return {ok: true, data: data.order};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmOrder(serverUrl: string, orderId: string): Promise<CrmResult<undefined>> {
    try {
        const data = await apiFetch<{ok: boolean; error?: string}>(serverUrl, `${ORDERS_BASE}/${orderId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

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

const SAMPLES_BASE = '/plugins/com.mattermost.my-crm/api/samples';

/** 我的打样单列表（更新时间倒序；可按状态/客户过滤） */
export async function fetchCrmSamples(serverUrl: string, filters?: {status?: CrmSampleStatus; contact_id?: string}): Promise<CrmSample[]> {
    const query = new URLSearchParams();
    if (filters?.status) {
        query.set('status', filters.status);
    }
    if (filters?.contact_id) {
        query.set('contact_id', filters.contact_id);
    }
    const qs = query.toString();
    const data = await apiFetch<{ok: boolean; samples?: CrmSample[]}>(serverUrl, `${SAMPLES_BASE}${qs ? `?${qs}` : ''}`, {method: 'get'});
    return data?.samples || [];
}

export async function createCrmSample(serverUrl: string, formData: CrmSampleFormData): Promise<CrmResult<CrmSample>> {
    try {
        const data = await apiFetch<{ok: boolean; sample?: CrmSample; error?: string}>(serverUrl, SAMPLES_BASE, {method: 'post', body: formData});
        if (data?.ok && data.sample) {
            return {ok: true, data: data.sample};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmSample(serverUrl: string, sampleId: string, formData: CrmSampleFormData): Promise<CrmResult<CrmSample>> {
    try {
        const data = await apiFetch<{ok: boolean; sample?: CrmSample; error?: string}>(serverUrl, `${SAMPLES_BASE}/${sampleId}`, {method: 'put', body: formData});
        if (data?.ok && data.sample) {
            return {ok: true, data: data.sample};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmSample(serverUrl: string, sampleId: string): Promise<CrmResult<undefined>> {
    try {
        const data = await apiFetch<{ok: boolean; error?: string}>(serverUrl, `${SAMPLES_BASE}/${sampleId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

/** 打样跟进记录（时间倒序） */
export async function fetchCrmSampleNotes(serverUrl: string, sampleId: string): Promise<CrmSampleNote[]> {
    const data = await apiFetch<{ok: boolean; notes?: CrmSampleNote[]}>(serverUrl, `${SAMPLES_BASE}/${sampleId}/notes`, {method: 'get'});
    return data?.notes || [];
}

export async function addCrmSampleNote(serverUrl: string, sampleId: string, text: string): Promise<CrmResult<CrmSampleNote>> {
    try {
        const data = await apiFetch<{ok: boolean; note?: CrmSampleNote; error?: string}>(serverUrl, `${SAMPLES_BASE}/${sampleId}/notes`, {method: 'post', body: {text}});
        if (data?.ok && data.note) {
            return {ok: true, data: data.note};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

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

const PRODUCTS_BASE = '/plugins/com.mattermost.my-crm/api/products';

/** 我的产品列表（更新时间倒序；可按类别过滤） */
export async function fetchCrmProducts(serverUrl: string, category?: string): Promise<CrmProduct[]> {
    const query = category ? `?category=${encodeURIComponent(category)}` : '';
    const data = await apiFetch<{ok: boolean; products?: CrmProduct[]}>(serverUrl, `${PRODUCTS_BASE}${query}`, {method: 'get'});
    return data?.products || [];
}

export async function createCrmProduct(serverUrl: string, formData: CrmProductFormData): Promise<CrmResult<CrmProduct>> {
    try {
        const data = await apiFetch<{ok: boolean; product?: CrmProduct; error?: string}>(serverUrl, PRODUCTS_BASE, {method: 'post', body: formData});
        if (data?.ok && data.product) {
            return {ok: true, data: data.product};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function updateCrmProduct(serverUrl: string, productId: string, formData: CrmProductFormData): Promise<CrmResult<CrmProduct>> {
    try {
        const data = await apiFetch<{ok: boolean; product?: CrmProduct; error?: string}>(serverUrl, `${PRODUCTS_BASE}/${productId}`, {method: 'put', body: formData});
        if (data?.ok && data.product) {
            return {ok: true, data: data.product};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function deleteCrmProduct(serverUrl: string, productId: string): Promise<CrmResult<undefined>> {
    try {
        const data = await apiFetch<{ok: boolean; error?: string}>(serverUrl, `${PRODUCTS_BASE}/${productId}`, {method: 'delete'});
        if (data?.ok) {
            return {ok: true};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}

export async function addCrmNote(serverUrl: string, contactId: string, text: string): Promise<CrmResult<CrmNote>> {
    try {
        const data = await apiFetch<{ok: boolean; note?: CrmNote; error?: string}>(serverUrl, `${BASE}/${contactId}/notes`, {method: 'post', body: {text}});
        if (data?.ok && data.note) {
            return {ok: true, data: data.note};
        }
        return {ok: false, error: data?.error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}
