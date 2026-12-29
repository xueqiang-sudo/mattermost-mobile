// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

/**
 * 上传文件名规范化：原生上传客户端用本地路径的 basename 作为 multipart
 * filename（Android NetworkClient.kt uri.lastPathSegment），服务器据此命名
 * 文件并在聊天列表预览显示。选取器拷贝出的临时名（document_picker_temp_*
 * 等）或下载缓存名若直接上传，服务器端与预览都会显示临时名。
 * 这里在上传前把文件复制到一个 basename=期望文件名的缓存副本。
 * （原实现来自 workbench_api.ts 云盘/知识库上传，聊天上传同款问题共用）
 */
export async function ensureUploadBasename(fileUri: string, fileName: string): Promise<string> {
    try {
        const safeName = fileName.replace(/[/\\]/g, '');
        if (!safeName || !fileUri) {
            return fileUri;
        }
        const withScheme = fileUri.startsWith('file://') ? fileUri : `file://${fileUri}`;
        const currentBase = decodeURIComponent(withScheme.split('/').pop() || '');
        if (currentBase === safeName) {
            return fileUri; // basename 已正确，无需复制
        }
        const {cacheDirectory, makeDirectoryAsync, copyAsync} = await import('expo-file-system');
        const dir = `${cacheDirectory}upload_name_${Date.now()}/`;
        await makeDirectoryAsync(dir, {intermediates: true});
        const dest = `${dir}${safeName}`;
        await copyAsync({from: withScheme, to: dest});
        return dest;
    } catch {
        // 复制失败回退原路径（上传仍能完成，仅文件名保持原 basename）
        return fileUri;
    }
}
