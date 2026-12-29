// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useMemo, useRef} from 'react';
import {useIntl} from 'react-intl';
import {DeviceEventEmitter, Image} from 'react-native';
import {copyAsync, makeDirectoryAsync} from 'expo-file-system';

import {addFilesToDraft, removeDraft, removeDraftFile, updateDraftFile} from '@actions/local/draft';
import {uploadFile} from '@actions/remote/file';
import {createPost, createBatchPendingPosts, updatePostFileIds, markPostUploadFailed} from '@actions/remote/post';
import DatabaseManager from '@database/manager';
import NetworkManager from '@managers/network_manager';
import {Events, Screens} from '@constants';
import {MESSAGE_TYPE, SNACK_BAR_TYPE} from '@constants/snack_bar';
import {useServerUrl} from '@context/server';
import useFileUploadError from '@hooks/file_upload_error';
import DraftEditPostUploadManager from '@managers/draft_upload_manager';
import {copyDriveFileToChannel} from '@screens/home/apps/workbench_api';
import {ensureUploadBasename} from '@utils/ensure_upload_basename';
import {getErrorMessage} from '@utils/errors';
import {
    clearDraftVideoProcessingAborted,
    isDraftVideoLocalProcessingFile,
    isDraftVideoProcessingAborted,
    markDraftVideoProcessingAborted,
    type DraftVideoProcessingBridge,
} from '@utils/file/draft_video_local_processing';
import {fileExists, fileMaxWarning, fileSizeWarning, getExtensionFromMime, getLocalFilePathFromFile, uploadDisabledWarning} from '@utils/file';
import {completeProgress, emitProgress, failProgress, startProgress} from '@utils/file/optimistic_upload_progress';
import {generateId} from '@utils/general';
import {logError} from '@utils/log';
import {showSnackBar} from '@utils/snack_bar';
import {debugLog} from '@store/debug_log';

import SendHandler from '../send_handler';

import type {ErrorHandlers} from '@typings/components/upload_error_handlers';

type Props = {
    testID?: string;
    channelId: string;
    cursorPosition: number;
    rootId?: string;
    quotedPostId?: string;
    canShowPostPriority?: boolean;
    files?: FileInfo[];
    maxFileCount: number;
    maxFileSize: number;
    canUploadFiles: boolean;
    currentUserId: string;
    updateCursorPosition: React.Dispatch<React.SetStateAction<number>>;
    updatePostInputTop: (top: number) => void;
    updateValue: React.Dispatch<React.SetStateAction<string>>;
    value: string;
    setIsFocused: (isFocused: boolean) => void;
    useChatInputStyle?: boolean;

    /** 额外注入到 post.props 的字段（如智能笔记的 notebook_note_id） */
    postProps?: Record<string, unknown>;
}

const emptyFileList: FileInfo[] = [];

/**
 * UI 层文件数量硬限制：9 个。
 * 服务端配置可能允许 10 个或更多，但多文件（9+）同时渲染会导致 FlashList
 * 布局测量问题（文件信息重叠/不渲染），因此在 UI 层做更严格的限制。
 */
const UI_MAX_FILE_COUNT = 9;

export default function DraftHandler(props: Props) {
    const {
        testID,
        channelId,
        cursorPosition,
        rootId = '',
        quotedPostId = '',
        canShowPostPriority,
        files,
        maxFileCount: serverMaxFileCount,
        maxFileSize,
        canUploadFiles,
        currentUserId,
        updateCursorPosition,
        updatePostInputTop,
        updateValue,
        value,
        setIsFocused,
        useChatInputStyle,
        postProps,
    } = props;

    const serverUrl = useServerUrl();
    const intl = useIntl();

    // UI 层限制：取服务端配置和 UI 硬限制的较小值
    const maxFileCount = Math.min(serverMaxFileCount, UI_MAX_FILE_COUNT);

    const uploadErrorHandlers = useRef<ErrorHandlers>({});
    const {uploadError, newUploadError} = useFileUploadError();

    const clearDraft = useCallback(() => {
        removeDraft(serverUrl, channelId, rootId);
        updateValue('');
    }, [serverUrl, channelId, rootId]);

    // Helper function to get image dimensions
    const getImageDimensions = (uri: string): Promise<{width: number; height: number}> => {
        return new Promise((resolve) => {
            Image.getSize(
                uri,
                (width, height) => resolve({width, height}),
                () => resolve({width: 800, height: 600}), // Default on error
            );
        });
    };

    const addFiles = useCallback((newFiles: FileInfo[]) => {
        debugLog('DRAFT', `[addFiles] called with ${newFiles.length} files`);
        debugLog('DRAFT', `[addFiles] file details:`, newFiles.map((f, i) => ({
            index: i,
            name: f.name,
            id: f.id,
            clientId: f.clientId,
            uri: f.uri,
            localPath: f.localPath,
            extension: f.extension,
            mime_type: f.mime_type,
            size: f.size,
            width: f.width,
            height: f.height,
        })));

        if (!newFiles.length) {
            debugLog('DRAFT', '[addFiles] no files provided, exiting');
            return;
        }

        if (!canUploadFiles) {
            debugLog('DRAFT', '[addFiles] upload disabled, showing error');
            newUploadError(uploadDisabledWarning(intl));
            return;
        }

        const currentFileCount = files?.length || 0;
        const availableCount = maxFileCount - currentFileCount;
        debugLog('DRAFT', `[addFiles] currentFileCount=${currentFileCount}, availableCount=${availableCount}, newFilesCount=${newFiles.length}`);
        if (newFiles.length > availableCount) {
            debugLog('DRAFT', `[addFiles] too many files, showing error`);
            newUploadError(fileMaxWarning(intl, maxFileCount));
            return;
        }

        const largeFile = newFiles.find((file) => file.size > maxFileSize);
        if (largeFile) {
            debugLog('DRAFT', `[addFiles] file too large: ${largeFile.name}, size=${largeFile.size}`);
            newUploadError(fileSizeWarning(intl, maxFileSize));
            return;
        }


        // Optimistic UI: create posts immediately, upload files in background
        void (async () => {
            try {
                debugLog('DRAFT', `addFiles: start, count=${newFiles.length}`);
                // Filter out video processing files
                debugLog('DRAFT', `addFiles: filtering files`);
                const filesToUpload = newFiles.filter(file => !isDraftVideoLocalProcessingFile(file));
                debugLog('DRAFT', `addFiles: after filter, count=${filesToUpload.length}`);

                if (filesToUpload.length === 0) {
                    debugLog('DRAFT', `addFiles: no files to upload after filtering`);
                    return;
                }

                // 微信式：每个文件一条 post，各自头像/时间戳，垂直排列，
                // 通过同一个 batch_id 关联为一个批次（支持「撤回本条 / 撤回本次全部」）。
                // 单文件时不挂 batch_id/batch_total，作为普通单条 post 处理
                // （长按走普通单条撤回分支，无「撤回本次全部」入口）。
                // batch_id 格式对齐 webapp（use_submit.tsx）：batch_<ts>_<rand>。
                // 注意：mobile 的 deletePostBatch 用 WatermelonDB Q.like 匹配 props，
                // 其中 '_' 是 LIKE 单字符通配符——已在 deletePostBatch 内对 batchId 做转义。
                const isMultiFile = filesToUpload.length > 1;
                const batchId = isMultiFile
                    ? `batch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
                    : undefined;
                debugLog('DRAFT', `addFiles: batchId=${batchId ?? 'none (single file)'}, fileCount=${filesToUpload.length}`);

                // Phase 0: Copy existing server files and cloud drive files to get new file IDs (like webapp's forward)
                debugLog('DRAFT', `addFiles: Phase 0 - detecting existing server files and cloud drive files`);
                const existingServerFiles = filesToUpload.filter(file =>
                    Boolean(file.post_id) && Boolean(file.id) && !file.id.startsWith('pending_')
                );
                const oldToNewIdMap: Record<string, string> = {};
                // Preserve localPath from original files so copied files can preview without re-download
                const oldIdToLocalPath: Record<string, string> = {};

                // Files marked with _skipPhase0 are already on the server and attached
                // to the target channel (e.g., cloud drive picker pre-copied them via
                // copyDriveFileToChannel). Re-copying would create duplicates, so just
                // keep their IDs as-is and let Phase 1 treat them as existing server files.
                const preCopiedFileIds = new Set(
                    filesToUpload
                        .filter(f => (f as FileInfo & {_skipPhase0?: boolean})._skipPhase0 && f.id)
                        .map(f => f.id!),
                );
                if (preCopiedFileIds.size > 0) {
                    preCopiedFileIds.forEach(id => {
                        oldToNewIdMap[id] = id;
                        // Preserve localPath for pre-copied files too
                        const file = filesToUpload.find(f => f.id === id);
                        if (file?.localPath) {
                            oldIdToLocalPath[id] = file.localPath;
                        }
                    });
                    debugLog('DRAFT', `addFiles: Phase 0 - skipping copy for ${preCopiedFileIds.size} pre-copied cloud drive files`);
                }

                // 【关键修复】检测云盘文件并先复制到频道
                const cloudDriveFiles = filesToUpload.filter(f =>
                    (f as FileInfo & {_needsCopyToChannel?: boolean})._needsCopyToChannel &&
                    (f as FileInfo & {_cloudDriveFileId?: string})._cloudDriveFileId &&
                    (f as FileInfo & {_cloudDriveTeamId?: string})._cloudDriveTeamId
                );

                if (cloudDriveFiles.length > 0) {
                    debugLog('DRAFT', `addFiles: Phase 0 - copying ${cloudDriveFiles.length} cloud drive files to channel`);
                    for (const cdFile of cloudDriveFiles) {
                        const cdFileInfo = cdFile as FileInfo & {_cloudDriveFileId?: string; _cloudDriveTeamId?: string};
                        try {
                            debugLog('DRAFT', `addFiles: Phase 0 - copying cloud drive file: ${cdFile.name} (driveId=${cdFileInfo._cloudDriveFileId})`);
                            const copied = await copyDriveFileToChannel(serverUrl, cdFileInfo._cloudDriveTeamId!, cdFileInfo._cloudDriveFileId!, channelId);
                            if (copied && copied.id) {
                                debugLog('DRAFT', `addFiles: Phase 0 - cloud drive file copied successfully: ${cdFile.name} -> ${copied.id}`);
                                // Map the pending ID to the server file ID
                                oldToNewIdMap[cdFile.id!] = copied.id;
                                // Mark as existing server file so Phase 1 treats it correctly
                                (cdFile as any)._copiedServerFileId = copied.id;
                                (cdFile as any)._copiedServerFile = copied;
                            } else {
                                debugLog('DRAFT', `addFiles: Phase 0 - cloud drive copy returned no file ID`);
                            }
                        } catch (copyError) {
                            debugLog('DRAFT', `addFiles: Phase 0 - cloud drive copy ERROR: ${copyError instanceof Error ? copyError.message : String(copyError)}`);
                            // Continue with other files even if one fails
                        }
                    }
                }

                const filesToCopy = existingServerFiles.filter(f => !preCopiedFileIds.has(f.id!));

                if (filesToCopy.length > 0) {
                    debugLog('DRAFT', `addFiles: Phase 0 - copying ${filesToCopy.length} existing server files`);
                    try {
                        const client = NetworkManager.getClient(serverUrl);
                        const originalFileIds = filesToCopy.map(f => f.id!);
                        debugLog('DRAFT', `addFiles: Phase 0 - calling copyFiles with IDs: ${originalFileIds.join(', ')}`);
                        const copyResult = await client.copyFiles(originalFileIds);
                        debugLog('DRAFT', `addFiles: Phase 0 - copyFiles returned: ${JSON.stringify(copyResult)}`);
                        const newIds = copyResult.file_ids;

                        // Map old IDs to new IDs and preserve localPath
                        originalFileIds.forEach((oldId, index) => {
                            const newId = newIds[index];
                            const originalFile = filesToCopy[index];
                            if (newId) {
                                oldToNewIdMap[oldId] = newId;
                                // Store localPath from original file so copied file can preview without re-download
                                if (originalFile.localPath) {
                                    oldIdToLocalPath[oldId] = originalFile.localPath;
                                }
                                debugLog('DRAFT', `addFiles: Phase 0 - mapped ${oldId} -> ${newId}, localPath=${originalFile.localPath || 'none'}`);
                            }
                        });
                    } catch (copyError) {
                        debugLog('DRAFT', `addFiles: Phase 0 ERROR - ${copyError instanceof Error ? copyError.message : String(copyError)}`);
                        // Don't throw - just log the error and continue with original file IDs
                        // This allows the upload to proceed even if copy fails
                        console.warn('[addFiles] Failed to copy files, will use original IDs:', copyError);
                    }
                } else if (preCopiedFileIds.size === 0) {
                    debugLog('DRAFT', `addFiles: Phase 0 - no existing server files to copy`);
                }

                // Phase 1: Prepare all files with dimensions in parallel
                debugLog('DRAFT', `addFiles: Phase 1 - preparing files`);
                debugLog('DRAFT', `addFiles: Phase 1 - starting Promise.all for ${filesToUpload.length} files`);

                // Debug: log all incoming files to check post_id presence
                filesToUpload.forEach((file, i) => {
                    debugLog('DRAFT', `addFiles: Phase 1 - file ${i}: id=${file.id}, post_id=${file.post_id}, source=${(file as any).source}, hasUri=${Boolean(file.uri)}`);
                });

                const filesWithPostData = await Promise.all(
                    filesToUpload.map(async (file, index) => {
                        debugLog('DRAFT', `addFiles: Phase 1 - processing file ${index + 1}/${filesToUpload.length}: ${file.name}`);

                        // Detect existing server files (from group files tab) - they have a real server ID and post_id
                        // OR from channel source (聊天tab) where post_id might be empty but it's still a server file
                        // OR cloud drive files that were copied in Phase 0
                        const isExistingServerFile =
                            (Boolean(file.post_id) && Boolean(file.id) && !file.id.startsWith('pending_')) ||
                            ((file as any).source === 'channel' && Boolean(file.id) && !file.id.startsWith('pending_')) ||
                            Boolean((file as any)._copiedServerFileId);

                        if (isExistingServerFile) {
                            debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: existing server file, id=${file.id}, source=${(file as any).source}, isCopied=${Boolean((file as any)._copiedServerFileId)}`);
                        } else {
                            debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: new local file (will upload), post_id=${file.post_id}, id=${file.id}, source=${(file as any).source}, isPending=${file.id?.startsWith('pending_')}`);
                        }

                        // Use the new copied file ID for existing server files, or generate pending ID for new files
                        const pendingFileId = isExistingServerFile ? (oldToNewIdMap[file.id!] || file.id!) : `pending_${generateId()}`;

                        const fileName = file.name || '';
                        const extension = fileName.includes('.') ? fileName.split('.').pop() || '' : '';

                        const isImageFile = file.mime_type?.startsWith('image/') || extension.match(/^(jpg|jpeg|png|gif|webp|heic|heif)$/i);
                        const hasPreviewImage = Boolean(isImageFile);

                        debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: isImage=${isImageFile}, extension=${extension}, isExisting=${isExistingServerFile}`);

                        let fileWidth = file.width;
                        let fileHeight = file.height;

                        if (isImageFile && (!fileWidth || !fileHeight)) {
                            const imageUri = file.localPath || file.uri || '';
                            debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: fetching dimensions for URI: ${imageUri}`);
                            if (imageUri) {
                                try {
                                    const dimensions = await getImageDimensions(imageUri);
                                    fileWidth = dimensions.width;
                                    fileHeight = dimensions.height;
                                    debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: got dimensions ${fileWidth}x${fileHeight}`);
                                } catch (dimError) {
                                    debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: ERROR getting dimensions: ${dimError instanceof Error ? dimError.message : String(dimError)}`);
                                    // Continue with defaults
                                }
                            }
                        }

                        fileWidth = fileWidth || (isImageFile ? 800 : 100);
                        fileHeight = fileHeight || (isImageFile ? 600 : 100);

                        debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: final dimensions ${fileWidth}x${fileHeight}`);

                        // 上传路径文件名规范化：原生上传用 localPath 的 basename 作为
                        // 服务器端文件名（聊天列表预览显示），选取器临时名 basename ≠
                        // 期望名时先复制到正确名的缓存副本（云盘 ensureUploadBasename 同款）
                        let uploadLocalPath = file.localPath || oldIdToLocalPath[file.id!] || file.uri || '';
                        if (uploadLocalPath && fileName) {
                            uploadLocalPath = await ensureUploadBasename(uploadLocalPath, fileName);
                        }

                        const localFile: FileInfo = {
                            ...file,
                            id: pendingFileId,
                            // 稳定的 clientId 用于逐文件上传进度订阅（渲染层按此订阅进度条）
                            clientId: file.clientId || pendingFileId,
                            post_id: '',
                            user_id: currentUserId,
                            name: fileName,
                            extension,
                            size: file.size || 0,
                            mime_type: file.mime_type || 'application/octet-stream',
                            has_preview_image: hasPreviewImage,
                            height: fileHeight,
                            width: fileWidth,
                            // For copied server files, inherit localPath from original file to avoid re-download
                            localPath: uploadLocalPath,
                            uri: file.uri || '',
                            create_at: Date.now(),
                            update_at: Date.now(),
                        };

                        debugLog('DRAFT', `addFiles: Phase 1 - file ${index + 1}: localFile prepared`, {
                            id: localFile.id,
                            name: localFile.name,
                            localPath: localFile.localPath,
                            uri: localFile.uri,
                            extension: localFile.extension,
                            mime_type: localFile.mime_type,
                            width: localFile.width,
                            height: localFile.height,
                            inheritedLocalPath: oldIdToLocalPath[file.id!] ? 'yes' : 'no',
                        });

                        return {localFile, isExistingServerFile};
                    }),
                );

                debugLog('DRAFT', `addFiles: Phase 1 COMPLETE, prepared ${filesWithPostData.length} files`);

                // ─── Phase 1.5: 对齐 webapp 双流程 ───
                // 图片文件（有 localPath/uri）：先上传，再 createPost（接收端立即看到图片）
                // 普通文件：先 createPost，再上传，再 patchPost
                const IMAGE_UPLOAD_CONCURRENCY = 2;  // 图片压缩并发限制（防内存爆炸）
                const uploadedImageFileIds: Record<number, string> = {};  // index -> real file_id

                const imageFilesToUpload = filesWithPostData
                    .map((item, index) => ({...item, index}))
                    .filter(({localFile, isExistingServerFile}) => {
                        // 只上传有本地路径的新图片文件（已有服务器的文件跳过）
                        if (isExistingServerFile) return false;
                        const hasLocalPath = Boolean(localFile.localPath || localFile.uri);
                        const isImage = localFile.mime_type?.startsWith('image/') ||
                                       localFile.extension?.match(/^(jpg|jpeg|png|gif|webp|heic|heif)$/i);
                        return hasLocalPath && isImage;
                    });

                if (imageFilesToUpload.length > 0) {
                    debugLog('DRAFT', `addFiles: Phase 1.5 - uploading ${imageFilesToUpload.length} images FIRST (blocking)`);

                    // 分批并行上传图片（限制并发数防内存爆炸）
                    const imageQueue = [...imageFilesToUpload];
                    while (imageQueue.length > 0) {
                        const batch = imageQueue.splice(0, IMAGE_UPLOAD_CONCURRENCY);
                        debugLog('DRAFT', `addFiles: Phase 1.5 - uploading batch of ${batch.length} images`);

                        await Promise.all(batch.map(async ({localFile, index}) => {
                            const progressKey = localFile.id!;
                            startProgress(progressKey);

                            try {
                                debugLog('DRAFT', `addFiles: Phase 1.5 - uploading image ${index + 1}: ${localFile.name}`);

                                const uploadedFile = await new Promise<FileInfo>((resolve, reject) => {
                                    uploadFile(
                                        serverUrl,
                                        localFile,
                                        channelId,
                                        (progress) => emitProgress(progressKey, progress),
                                        (response) => {
                                            if (response.code !== 201 || !response.data?.file_infos?.length) {
                                                const errorMsg = (response.data?.message as string) || 'Upload failed';
                                                reject(new Error(errorMsg));
                                                return;
                                            }
                                            const fi = response.data.file_infos[0] as FileInfo;
                                            fi.clientId = localFile.clientId;
                                            fi.localPath = localFile.localPath;
                                            resolve(fi);
                                        },
                                        (err) => reject(err),
                                        0,
                                        false,
                                    );
                                });

                                completeProgress(progressKey);
                                uploadedImageFileIds[index] = uploadedFile.id!;

                                debugLog('DRAFT', `addFiles: Phase 1.5 - image ${index + 1} uploaded, real file_id=${uploadedFile.id}`);
                            } catch (uploadErr) {
                                failProgress(progressKey);
                                logError('[addFiles image upload]', uploadErr);
                                debugLog('DRAFT', `addFiles: Phase 1.5 ERROR - image ${index + 1}: ${uploadErr instanceof Error ? uploadErr.message : String(uploadErr)}`);
                                // 上传失败不影响后续 createPost，只是接收端需要等待 patchPost
                            }
                        }));
                    }

                    debugLog('DRAFT', `addFiles: Phase 1.5 COMPLETE, uploaded ${Object.keys(uploadedImageFileIds).length} images`);
                }

                // Phase 2: 每个文件一条 pending post（各自头像/时间戳），多文件时共享 batch_id。
                // 单文件时不挂 batch_id/batch_order/batch_total，作为普通单条 post 处理；
                // 多文件时 batch_order/batch_total 便于 UI 判断批次与排序。
                // 【性能】所有 post 合并成一次 createBatchPendingPosts 写入：单次 DB 事务、
                // 聊天列表只触发一次 observe() 重渲染。多文件时 N 条 post 同时出现，
                // 避免逐条写库导致的 N 次重渲染卡顿。
                debugLog('DRAFT', `addFiles: Phase 2 - create ${filesWithPostData.length} pending posts in one batch, batchId=${batchId ?? 'none'}`);

                const batchTotal = filesWithPostData.length;

                const postsToCreate = filesWithPostData.map(({localFile, isExistingServerFile}, orderIdx) => {
                    // 单文件：pending_post_id 用 pending_<rand>，props 不含 batch 元数据。
                    // 多文件：pending_post_id 用 <batchId>#<order>，props 含 batch 元数据。
                    const pendingPostId = isMultiFile
                        ? `${batchId}#${orderIdx}`
                        : `pending_${generateId()}`;

                    // ─── 对齐 webapp 双流程：图片 vs 普通文件 ───
                    const realImageFileId = uploadedImageFileIds[orderIdx];  // Phase 1.5 上传的真实图片 file_id
                    const isImageAlreadyUploaded = Boolean(realImageFileId);

                    const props: Record<string, unknown> = {};
                    if (isMultiFile) {
                        props.batch_id = batchId;
                        props.batch_order = orderIdx;
                        props.batch_total = batchTotal;
                    }

                    // ─── 微信风格 + webapp 对齐 ───
                    // 图片文件（已上传）：message 包含 !{file:real_id}，file_ids 包含真实 ID，无 pending 标记
                    // 普通文件（待上传）：message 为空，file_ids 为空（或 pending ID），带 pending_files/upload_progress
                    let message = '';
                    let fileIds: string[] = [];

                    if (isImageAlreadyUploaded) {
                        // 图片文件：已上传，使用真实 file_id
                        message = `!{file:${realImageFileId}}`;
                        fileIds = [realImageFileId!];
                        debugLog('DRAFT', `addFiles: Phase 2 - image ${orderIdx + 1} using real file_id=${realImageFileId}`);
                    } else if (isExistingServerFile) {
                        // 已有服务器文件：使用真实 file_id
                        message = `!{file:${localFile.id}}`;
                        fileIds = [localFile.id!];
                    } else {
                        // 普通文件（待上传）：空 message，pending file_id，带 pending 标记
                        message = '';
                        fileIds = [localFile.id!];  // pending ID for local tracking

                        // 对齐 webapp：使用 snake_case 字段名（client_id, mime_type）
                        props.pending_files = [{
                            client_id: localFile.clientId || localFile.id,  // snake_case
                            name: localFile.name,
                            size: localFile.size || 0,
                            mime_type: localFile.mime_type || 'application/octet-stream',  // snake_case
                            previewUrl: null,  // 普通文件无预览
                        }];
                        props.upload_progress = {
                            [localFile.clientId || localFile.id!]: {
                                progress: 0,
                                status: 'uploading',
                            },
                        };
                    }

                    // ─── 对齐 webapp：图片文件使用真实 file_id 创建 File 记录 ───
                    // 这样 createPost 函数会用真实 ID 创建本地 File 记录，无需后续 updatePostFileIds
                    const fileForRecord = isImageAlreadyUploaded
                        ? {...localFile, id: realImageFileId!}  // 使用真实 file_id
                        : localFile;  // 保持 pending file_id（后续上传后替换）

                    return {
                        post: {
                            pending_post_id: pendingPostId,
                            user_id: currentUserId,
                            channel_id: channelId,
                            root_id: rootId,
                            message,
                            file_ids: fileIds,
                            props,
                        } as Post,
                        files: [fileForRecord],
                    };
                });

                const batchResult = await createBatchPendingPosts(serverUrl, postsToCreate);
                if (batchResult.error) {
                    debugLog('DRAFT', `addFiles: Phase 2 ERROR - ${batchResult.error}`);
                    throw batchResult.error;
                }
                const batchData = batchResult.data ?? [];
                debugLog('DRAFT', `addFiles: Phase 2 COMPLETE, created ${batchData.length} posts`);

                // Phase 3: 为每条 pending post 各自调服务端 createPost。
                // 【优化】并行调用 createPost，限制并发数为 3，避免串行 API 调用
                // 9 个 post：串行 9×200ms=1800ms → 并行 3×200ms=600ms（3x 提升）
                const POST_CREATE_CONCURRENCY = 9;  // 最多9个文件，一次性创建所有帖子
                debugLog('DRAFT', `addFiles: Phase 3 - calling server API for ${batchData.length} posts (parallel)`);

                const createdPostIds: string[] = new Array(batchData.length);
                // Store server-generated file_ids for use during upload
                const serverFileIds: Array<string | undefined> = new Array(batchData.length);
                const postQueue = batchData.map((item, index) => ({...item, index}));

                while (postQueue.length > 0) {
                    const postBatch = postQueue.splice(0, POST_CREATE_CONCURRENCY);
                    debugLog('DRAFT', `addFiles: Phase 3 - creating batch of ${postBatch.length} posts`);

                    await Promise.all(postBatch.map(async ({pendingPostId: serverPendingPostId, post: serverPost, files: serverFiles, index}) => {
                        let createdPostId = serverPendingPostId;
                        let phase3Failed = false;  // 标记 Phase 3 是否失败
                        try {
                            const result = await createPost(
                                serverUrl,
                                {...serverPost, pending_post_id: serverPendingPostId},
                                serverFiles,
                                true, // Skip pending post creation (already done in batch)
                            );

                            if (result.error) {
                                debugLog('DRAFT', `addFiles: Phase 3 ERROR (post ${index}) - ${result.error}`);
                                phase3Failed = true;
                            } else if (result.data?.postId) {
                                createdPostId = result.data.postId;
                                debugLog('DRAFT', `addFiles: Phase 3 - post ${index} created, id=${createdPostId}`);
                                // Capture server-generated file_id if available
                                if (result.data.pendingFiles && result.data.pendingFiles.length > 0) {
                                    serverFileIds[index] = result.data.pendingFiles[0].file_id;
                                    debugLog('DRAFT', `addFiles: Phase 3 - server file_id for post ${index}: ${serverFileIds[index]}`);
                                }
                            }
                        } catch (err) {
                            phase3Failed = true;
                            logError('[addFiles createPost]', err);
                            try {
                                debugLog('DRAFT', `addFiles: Phase 3 exception (post ${index}) - ${err}`);
                            } catch (logErr) {
                                // debugLog 本身出错时忽略，不影响主流程
                                logError('[addFiles createPost] debugLog failed', logErr);
                            }
                        }
                        createdPostIds[index] = createdPostId;
                        // 如果 Phase 3 失败，标记该索引，后续上传时跳过
                        if (phase3Failed) {
                            createdPostIds[index] = `FAILED:${serverPendingPostId}`;
                        }
                    }));
                }

                // Emit scroll to bottom immediately so user sees their post
                DeviceEventEmitter.emit(Events.POST_LIST_SCROLL_TO_BOTTOM, Screens.CHANNEL);

                // 每个文件各自上传并更新对应的那条 post（每文件一条 post）。
                debugLog('DRAFT', `addFiles: background upload - ${filesWithPostData.length} files, one post each`);

                // 【优化】并行上传文件，限制并发数为 3，避免串行上传导致用户等待过久
                // 9 个文件：串行 90秒 → 并行 30秒（3x 提升）
                const UPLOAD_CONCURRENCY = 9;  // 最多9个文件，一次性并行上传
                const uploadQueue = filesWithPostData.map((item, index) => ({
                    ...item,
                    postId: createdPostIds[index],
                    serverFileId: serverFileIds[index],
                    index,
                }));

                while (uploadQueue.length > 0) {
                    const batch = uploadQueue.splice(0, UPLOAD_CONCURRENCY);
                    debugLog('DRAFT', `addFiles: uploading batch of ${batch.length} files (remaining: ${uploadQueue.length})`);

                    // 并行上传当前批次
                    await Promise.all(batch.map(async ({localFile: file, isExistingServerFile, postId, serverFileId, index}) => {

                    // 进度键用 pending 文件 id（file.id），因为聊天列表从 DB 读取的 File 只有 id，无 clientId
                    const progressKey = file.id!;

                    // 【关键修复】检查 Phase 3 是否失败，如果失败则跳过上传
                    if (postId.startsWith('FAILED:')) {
                        debugLog('DRAFT', `addFiles: skipping upload for ${file.name} because Phase 3 failed`);
                        failProgress(progressKey);
                        return;
                    }

                    // Existing server files (group files tab): already uploaded, keep as-is
                    if (isExistingServerFile) {
                        debugLog('DRAFT', `addFiles: existing server file ${file.name}, no upload needed`);
                        completeProgress(progressKey);
                        try {
                            await updatePostFileIds(serverUrl, postId, [file]);
                        } catch (updateErr) {
                            logError('[addFiles updatePostFileIds]', updateErr);
                        }
                        return;
                    }

                    // ─── 对齐 webapp：图片文件已在 Phase 1.5 上传完成，跳过 ───
                    const realImageFileId = uploadedImageFileIds[index];
                    if (realImageFileId) {
                        debugLog('DRAFT', `addFiles: image ${file.name} already uploaded in Phase 1.5, file_id=${realImageFileId}, skipping upload`);
                        completeProgress(progressKey);
                        // 图片已在 Phase 2 的 createPost 中带了真实 file_id，无需再调 updatePostFileIds
                        // （服务器已经知道 file_id，本地 DB 也已在 Phase 3 的 createPost 中更新）
                        return;
                    }

                    startProgress(progressKey);

                    // 云盘文件：检查是否已在 Phase 0 复制成功
                    const cdFile = file as FileInfo & {_needsCopyToChannel?: boolean; _copiedServerFileId?: string; _copiedServerFile?: any};
                    if (cdFile._needsCopyToChannel) {
                        if (cdFile._copiedServerFileId && cdFile._copiedServerFile) {
                            // Phase 0 已复制成功，使用已复制的文件
                            debugLog('DRAFT', `addFiles: cloud drive file already copied in Phase 0: ${file.name} -> ${cdFile._copiedServerFileId}`);
                            const copied = cdFile._copiedServerFile;
                            completeProgress(progressKey);

                            // 【关键修复】在 patchPost 前设置 EphemeralStore，防止 handlePostEdited 重复处理
                            EphemeralStore.setCreatingPost(postId, postId);

                            try {
                                // 【参考 webapp】使用 patchPost 同时更新 message 和 file_ids
                                const client = NetworkManager.getClient(serverUrl);
                                await client.patchPost({
                                    id: postId,
                                    message: `!{file:${copied.id}}`,
                                    file_ids: [copied.id],
                                });
                                debugLog('DRAFT', `addFiles: cloud drive file ${file.name} post ${postId} updated with patchPost`);

                                // 【关键修复】调用 updatePostFileIds 更新本地 File 记录
                                // 把 pending File (id=pending_<uuid>) 替换为 server File (id=copied.id)
                                const serverFile: FileInfo = {
                                    ...copied,
                                    clientId: file.clientId || file.id,
                                    localPath: file.localPath,
                                };
                                await updatePostFileIds(serverUrl, postId, [serverFile]);
                                debugLog('DRAFT', `addFiles: cloud drive post ${postId} file records updated`);
                            } finally {
                                // 清理 EphemeralStore
                                EphemeralStore.unsetCreatingPost(postId, postId);
                            }
                        } else {
                            // Phase 0 复制失败，标记 post 失败
                            debugLog('DRAFT', `addFiles: cloud drive file copy failed in Phase 0: ${file.name}`);
                            logError('[addFiles cloudDriveCopy]', new Error('Cloud drive file copy failed in Phase 0'));
                            failProgress(progressKey);
                            await markPostUploadFailed(serverUrl, postId, file.name);
                        }
                        return;
                    }

                    debugLog('DRAFT', `addFiles: uploading file ${index + 1}/${filesWithPostData.length}: ${file.name}`, {
                        postId,
                        fileId: file.id,
                        localPath: file.localPath,
                        uri: file.uri,
                        extension: file.extension,
                        mime_type: file.mime_type,
                    });

                    try {
                        debugLog('DRAFT', `addFiles: creating upload promise for file ${index + 1}`);
                        const uploadedFile = await new Promise<FileInfo>((resolve, reject) => {
                            debugLog('DRAFT', `addFiles: calling uploadFile for ${file.name}`, {
                                serverFileId,
                            });
                            const {error} = uploadFile(
                                serverUrl,
                                file,
                                channelId,
                                (progress) => {
                                    emitProgress(progressKey, progress);
                                },
                                (response) => {
                                    debugLog('DRAFT', `addFiles: upload callback for ${file.name}`, {
                                        code: response.code,
                                        hasFileInfos: Boolean(response.data?.file_infos?.length),
                                    });
                                    if (response.code !== 201 || !response.data?.file_infos?.length) {
                                        const errorMsg = (response.data?.message as string) || intl.formatMessage({id: 'mobile.post.upload_failed', defaultMessage: 'Failed to upload file'});
                                        debugLog('DRAFT', `addFiles: upload failed for ${file.name}: ${errorMsg}`);
                                        reject(new Error(errorMsg));
                                        return;
                                    }
                                    debugLog('DRAFT', `addFiles: upload successful for ${file.name}`);
                                    const fi = response.data.file_infos[0] as FileInfo;
                                    fi.clientId = file.clientId;
                                    fi.localPath = file.localPath;
                                    // Preserve dimensions and mime_type from local file if server doesn't provide them
                                    if (!fi.width && file.width) {
                                        fi.width = file.width;
                                    }
                                    if (!fi.height && file.height) {
                                        fi.height = file.height;
                                    }
                                    if (!fi.mime_type && file.mime_type) {
                                        fi.mime_type = file.mime_type;
                                    }
                                    if (!fi.extension && file.extension) {
                                        fi.extension = file.extension;
                                    }
                                    if (!fi.name && file.name) {
                                        fi.name = file.name;
                                    }
                                    resolve(fi);
                                },
                                (err) => {
                                    const errorMsg = err?.message || intl.formatMessage({id: 'mobile.post.upload_failed', defaultMessage: 'Failed to upload file'});
                                    reject(new Error(errorMsg));
                                },
                                0, // skipBytes
                                false, // isBookmark
                                serverFileId, // Pass server-generated file_id for batch upload
                            );
                            if (error) {
                                reject(error);
                            }
                        });

                        debugLog('DRAFT', `addFiles: upload complete for file ${index + 1}`, {
                            id: uploadedFile.id,
                            name: uploadedFile.name,
                            clientId: uploadedFile.clientId,
                            localPath: uploadedFile.localPath,
                        });

                        completeProgress(progressKey);

                        // 上传成功：把相册/手机文件的缓存中转副本移到持久目录
                        // （documentDirectory/<server>/Files/...），并让 local_path 指向它。
                        // 否则自己发的文件 local_path 指向易失缓存，被系统清理后聊天里会裂图。
                        // 与「别人发的文件下载到持久目录」保持一致。
                        try {
                            const curPath = uploadedFile.localPath;
                            debugLog('DRAFT', `addFiles: checking persistent storage for ${uploadedFile.name}`, {
                                curPath,
                                fileId: uploadedFile.id,
                            });
                            if (curPath && uploadedFile.id) {
                                debugLog('DRAFT', `addFiles: step 1 - getting persistent path`, {
                                    serverUrl,
                                    fileId: uploadedFile.id,
                                    fileName: uploadedFile.name,
                                    fileExtension: uploadedFile.extension,
                                    fileMimeType: uploadedFile.mime_type,
                                    isServerUrlString: typeof serverUrl === 'string',
                                    isFileIdString: typeof uploadedFile.id === 'string',
                                });
                                let persistentPath: string;
                                try {
                                    persistentPath = getLocalFilePathFromFile(serverUrl, uploadedFile);
                                    debugLog('DRAFT', `addFiles: step 2 - persistent path obtained`, {persistentPath});
                                } catch (pathErr) {
                                    debugLog('DRAFT', `addFiles: getLocalFilePathFromFile failed`, {
                                        error: pathErr instanceof Error ? pathErr.message : String(pathErr),
                                        stack: pathErr instanceof Error ? pathErr.stack : undefined,
                                        serverUrlType: typeof serverUrl,
                                        fileType: typeof uploadedFile,
                                        fileIdType: typeof uploadedFile.id,
                                    });
                                    throw pathErr;
                                }

                                const srcWithScheme = curPath.startsWith('file://') ? curPath : `file://${curPath}`;
                                const dstWithScheme = persistentPath.startsWith('file://') ? persistentPath : `file://${persistentPath}`;
                                debugLog('DRAFT', `addFiles: step 3 - paths prepared`, {
                                    srcWithScheme,
                                    dstWithScheme,
                                    pathsMatch: srcWithScheme === dstWithScheme,
                                });

                                debugLog('DRAFT', `addFiles: step 4 - checking if file exists`, {curPath});
                                const exists = await fileExists(curPath);
                                debugLog('DRAFT', `addFiles: step 5 - file exists check result`, {exists});

                                if (srcWithScheme !== dstWithScheme && exists) {
                                    debugLog('DRAFT', `addFiles: step 6 - verifying expo-file-system functions`);
                                    // Verify functions are available
                                    if (typeof makeDirectoryAsync !== 'function' || typeof copyAsync !== 'function') {
                                        debugLog('DRAFT', `addFiles: CRITICAL - expo-file-system functions not available`, {
                                            makeDirectoryAsync: typeof makeDirectoryAsync,
                                            copyAsync: typeof copyAsync,
                                        });
                                        throw new Error('expo-file-system functions not available');
                                    }

                                    const dir = dstWithScheme.slice(0, dstWithScheme.lastIndexOf('/'));
                                    debugLog('DRAFT', `addFiles: step 7 - creating directory`, {dir});
                                    await makeDirectoryAsync(dir, {intermediates: true});
                                    debugLog('DRAFT', `addFiles: step 8 - directory created, copying file`, {from: srcWithScheme, to: dstWithScheme});
                                    await copyAsync({from: srcWithScheme, to: dstWithScheme});
                                    debugLog('DRAFT', `addFiles: step 9 - file copied successfully`);
                                    uploadedFile.localPath = persistentPath;
                                    debugLog('DRAFT', `addFiles: copied to persistent path ${persistentPath}`);
                                } else if (srcWithScheme === dstWithScheme) {
                                    debugLog('DRAFT', `addFiles: file already at persistent path, no move needed`);
                                } else {
                                    debugLog('DRAFT', `addFiles: skipping move`, {
                                        pathsMatch: srcWithScheme === dstWithScheme,
                                        fileExists: exists,
                                    });
                                }
                            }
                        } catch (moveErr) {
                            // 移动失败不致命：local_path 仍指向缓存，最坏是被清后重下。
                            debugLog('DRAFT', `addFiles: persist move failed (non-fatal): ${moveErr instanceof Error ? moveErr.message : String(moveErr)}`);
                        }

                        // 该文件上传完成，更新它自己那条 post 的真实 file id。
                        try {
                            await updatePostFileIds(serverUrl, postId, [uploadedFile]);
                            debugLog('DRAFT', `addFiles: post ${postId} updated with file ${uploadedFile.name}`);
                        } catch (updateErr) {
                            logError('[addFiles updatePostFileIds]', updateErr);
                            debugLog('DRAFT', `addFiles: ERROR updating post ${postId}`, {
                                error: updateErr instanceof Error ? updateErr.message : String(updateErr),
                            });
                        }
                    } catch (uploadErr) {
                        logError('[addFiles background upload]', uploadErr);
                        debugLog('DRAFT', `addFiles: upload ERROR for file ${index + 1} (${file.name})`, {
                            error: uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
                            stack: uploadErr instanceof Error ? uploadErr.stack : 'N/A',
                            postId,
                            fileId: file.id,
                        });
                        failProgress(progressKey);
                        // 该文件上传失败，标记它自己那条 post 为失败。
                        try {
                            await markPostUploadFailed(serverUrl, postId, file.name);
                            debugLog('DRAFT', `addFiles: post ${postId} marked as failed`);
                        } catch (markErr) {
                            debugLog('DRAFT', `addFiles: ERROR marking post as failed: ${markErr instanceof Error ? markErr.message : String(markErr)}`);
                        }
                        // Continue with other files even if one fails
                    }
                    })); // End of Promise.all

                    debugLog('DRAFT', `addFiles: batch complete, ${uploadQueue.length} files remaining`);
                } // End of while loop

                debugLog('DRAFT', `addFiles: all uploads complete`);


            } catch (err) {
                logError('[addFiles optimistic]', err);
                debugLog('DRAFT', `addFiles: CRITICAL ERROR in upload process`, {
                    error: err instanceof Error ? err.message : String(err),
                    stack: err instanceof Error ? err.stack : 'N/A',
                    fileCount: newFiles.length,
                });
                showSnackBar({
                    barType: SNACK_BAR_TYPE.CREATE_POST_ERROR,
                    customMessage: getErrorMessage(err),
                    type: MESSAGE_TYPE.ERROR,
                });
            }
        })();

        newUploadError(null);
    }, [intl, newUploadError, maxFileSize, serverUrl, files?.length, channelId, rootId, currentUserId]);

    const addVideoPlaceholder = useCallback((file: FileInfo) => {
        if (!canUploadFiles) {
            newUploadError(uploadDisabledWarning(intl));
            return;
        }

        const currentFileCount = files?.length || 0;
        const availableCount = maxFileCount - currentFileCount;
        if (availableCount < 1) {
            newUploadError(fileMaxWarning(intl, maxFileCount));
            return;
        }

        if (file.clientId) {
            clearDraftVideoProcessingAborted(file.clientId);
        }

        void addFilesToDraft(serverUrl, channelId, rootId, [file]);
        newUploadError(null);
    }, [canUploadFiles, channelId, files?.length, intl, maxFileCount, newUploadError, rootId, serverUrl]);

    const updateVideoPlaceholder = useCallback(async (clientId: string, file: FileInfo) => {
        await updateDraftFile(serverUrl, channelId, rootId, file);
    }, [serverUrl, channelId, rootId]);

    const removeVideoPlaceholder = useCallback((clientId: string) => {
        markDraftVideoProcessingAborted(clientId);
        void removeDraftFile(serverUrl, channelId, rootId, clientId);
    }, [serverUrl, channelId, rootId]);

    const completeVideoProcessing = useCallback((clientId: string, extracted: ExtractedFileInfo[]) => {
        if (isDraftVideoProcessingAborted(clientId)) {
            clearDraftVideoProcessingAborted(clientId);
            return;
        }

        const x = extracted[0];
        if (!x?.name || !x.mime_type) {
            void removeDraftFile(serverUrl, channelId, rootId, clientId);
            clearDraftVideoProcessingAborted(clientId);
            return;
        }

        const ext = getExtensionFromMime(x.mime_type) || x.name.split('.').pop() || 'mp4';
        const merged: FileInfo = {
            ...x,
            clientId,
            user_id: currentUserId,
            extension: ext,
            has_preview_image: x.has_preview_image ?? false,
            height: typeof x.height === 'number' ? x.height : 0,
            width: typeof x.width === 'number' ? x.width : 0,
            size: x.size ?? 0,
            name: x.name,
            mime_type: x.mime_type,
            localPath: x.localPath,
            uri: x.uri,
        };

        if (merged.size > maxFileSize) {
            void removeDraftFile(serverUrl, channelId, rootId, clientId);
            newUploadError(fileSizeWarning(intl, maxFileSize));
            clearDraftVideoProcessingAborted(clientId);
            return;
        }

        void updateDraftFile(serverUrl, channelId, rootId, merged).then(({error}) => {
            if (error || isDraftVideoProcessingAborted(clientId)) {
                clearDraftVideoProcessingAborted(clientId);
                return;
            }
            DraftEditPostUploadManager.prepareUpload(serverUrl, merged, channelId, rootId);
            uploadErrorHandlers.current[merged.clientId!] = DraftEditPostUploadManager.registerErrorHandler(merged.clientId!, newUploadError);
            clearDraftVideoProcessingAborted(clientId);
        });
        newUploadError(null);
    }, [channelId, currentUserId, intl, maxFileSize, newUploadError, rootId, serverUrl]);

    const draftVideoProcessingBridge: DraftVideoProcessingBridge = useMemo(() => ({
        currentUserId,
        addVideoPlaceholder,
        updateVideoPlaceholder,
        completeVideoProcessing,
        removeVideoPlaceholder,
    }), [addVideoPlaceholder, completeVideoProcessing, currentUserId, removeVideoPlaceholder, updateVideoPlaceholder]);

    /** Upload one image and post it immediately (WeChat-style local sticker); does not touch draft text or draft files. */
    const sendStandaloneStickerImage = useCallback(async (file: FileInfo) => {
        if (!canUploadFiles) {
            newUploadError(uploadDisabledWarning(intl));
            return;
        }
        if (file.size > maxFileSize) {
            newUploadError(fileSizeWarning(intl, maxFileSize));
            return;
        }
        newUploadError(null);
        try {
            const uploaded = await new Promise<FileInfo>((resolve, reject) => {
                const {error} = uploadFile(
                    serverUrl,
                    file,
                    channelId,
                    () => {/* progress */},
                    (response) => {
                        if (response.code !== 201 || !response.data?.file_infos?.length) {
                            const errorMsg = (response.data?.message as string) || intl.formatMessage({id: 'mobile.post.upload_failed', defaultMessage: 'Failed to upload file'});
                            reject(new Error(errorMsg));
                            return;
                        }
                        const fi = response.data.file_infos[0] as FileInfo;
                        fi.clientId = file.clientId;
                        fi.localPath = file.localPath;
                        // Preserve dimensions and mime_type from local file if server doesn't provide them
                        if (!fi.width && file.width) {
                            fi.width = file.width;
                        }
                        if (!fi.height && file.height) {
                            fi.height = file.height;
                        }
                        if (!fi.mime_type && file.mime_type) {
                            fi.mime_type = file.mime_type;
                        }
                        if (!fi.extension && file.extension) {
                            fi.extension = file.extension;
                        }
                        if (!fi.name && file.name) {
                            fi.name = file.name;
                        }
                        resolve(fi);
                    },
                    (err) => {
                        const errorMsg = err?.message || intl.formatMessage({id: 'mobile.post.upload_failed', defaultMessage: 'Failed to upload file'});
                        reject(new Error(errorMsg));
                    },
                );
                if (error) {
                    reject(error);
                }
            });
            const post = {
                user_id: currentUserId,
                channel_id: channelId,
                root_id: rootId,
                message: '',
            } as Post;
            await createPost(serverUrl, post, [uploaded]);
            DeviceEventEmitter.emit(Events.POST_LIST_SCROLL_TO_BOTTOM, Screens.CHANNEL);
        } catch (err) {
            logError('[sendStandaloneStickerImage]', err);
            showSnackBar({
                barType: SNACK_BAR_TYPE.CREATE_POST_ERROR,
                customMessage: getErrorMessage(err),
                type: MESSAGE_TYPE.ERROR,
            });
        }
    }, [canUploadFiles, channelId, currentUserId, intl, maxFileSize, newUploadError, rootId, serverUrl]);

    // This effect mainly handles keeping clean the uploadErrorHandlers, and
    // reinstantiate them on component mount and file retry.
    useEffect(() => {
        let loadingFiles: FileInfo[] = [];
        if (files) {
            loadingFiles = files.filter((v) => v.clientId && DraftEditPostUploadManager.isUploading(v.clientId));
        }

        for (const key of Object.keys(uploadErrorHandlers.current)) {
            if (!loadingFiles.find((v) => v.clientId === key)) {
                uploadErrorHandlers.current[key]?.();
                delete (uploadErrorHandlers.current[key]);
            }
        }

        for (const file of loadingFiles) {
            if (!uploadErrorHandlers.current[file.clientId!]) {
                uploadErrorHandlers.current[file.clientId!] = DraftEditPostUploadManager.registerErrorHandler(file.clientId!, newUploadError);
            }
        }
    }, [files]);

    return (
        <SendHandler
            testID={testID}
            channelId={channelId}
            rootId={rootId}
            quotedPostId={quotedPostId}
            canShowPostPriority={canShowPostPriority}
            useChatInputStyle={useChatInputStyle}

            // From draft handler
            cursorPosition={cursorPosition}
            value={value}
            files={files || emptyFileList}
            clearDraft={clearDraft}
            addFiles={addFiles}
            draftVideoProcessingBridge={draftVideoProcessingBridge}
            uploadFileError={uploadError}
            updateCursorPosition={updateCursorPosition}
            updatePostInputTop={updatePostInputTop}
            updateValue={updateValue}
            setIsFocused={setIsFocused}
            sendStandaloneStickerImage={sendStandaloneStickerImage}
            postProps={postProps}
        />
    );
}
