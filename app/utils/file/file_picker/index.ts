// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import RNUtils from '@dedalix/rnutils';
import {applicationName} from 'expo-application';
import {Alert, InteractionManager, Linking, Platform, StatusBar} from 'react-native';
import DocumentPicker, {type DocumentPickerResponse} from 'react-native-document-picker';
import {type Asset, type CameraOptions, type ImageLibraryOptions, type ImagePickerResponse, launchCamera, launchImageLibrary} from 'react-native-image-picker';
import Permissions from 'react-native-permissions';

import {debugLog} from '@store/debug_log';

import {ENABLE_IMAGE_COMPRESS, ENABLE_VIDEO_COMPRESS} from '@constants/media_processing';
import {showDraftVideoRecorderModal} from '@screens/draft_video_recorder/show_modal';
import {dismissBottomSheet} from '@screens/navigation';
import {extractFileInfo, lookupMimeType} from '@utils/file';
import {
    isDraftVideoProcessingAborted,
    type DraftVideoProcessingBridge,
} from '@utils/file/draft_video_local_processing';
import {compressChatImageAsset} from '@utils/file/compress_chat_image';
import {compressChatVideoAsset} from '@utils/file/compress_chat_video';
import {
    hideVideoCompressOverlay,
    showVideoCompressOverlay,
} from '@utils/file/video_compress_overlay';
import {logError, logWarning} from '@utils/log';
import {safeDecodeURIComponent} from '@utils/url';

import type {IntlShape} from 'react-intl';
import type {PhotoFile, VideoFile} from 'react-native-vision-camera';

export type {DraftVideoProcessingBridge} from '@utils/file/draft_video_local_processing';

type PermissionSource = 'camera' | 'storage' | 'photo_android' | 'photo_ios' | 'photo';

type DraftVideoPrepareContext = {
    clientId: string;
    bridge: DraftVideoProcessingBridge;
    onCompressProgress: (progress: number) => void;
};

export default class FilePickerUtil {
    private readonly uploadFiles: (files: ExtractedFileInfo[]) => void;
    private readonly intl: IntlShape;
    private readonly draftVideoBridge?: DraftVideoProcessingBridge;

    constructor(
        intl: IntlShape,
        uploadFiles: (files: ExtractedFileInfo[]) => void,
        draftVideoBridge?: DraftVideoProcessingBridge,
    ) {
        this.intl = intl;
        this.uploadFiles = uploadFiles;
        this.draftVideoBridge = draftVideoBridge;
    }

    private getPermissionMessages = (source: PermissionSource) => {
        const {formatMessage} = this.intl;
        const permissions: Record<string, { title: string; text: string }> = {
            camera: {
                title: formatMessage(
                    {
                        id: 'mobile.camera_photo_permission_denied_title',
                        defaultMessage:
                            '{applicationName} would like to access your camera',
                    },
                    {applicationName},
                ),
                text: formatMessage({
                    id: 'mobile.camera_photo_permission_denied_description',
                    defaultMessage:
                        'Take photos and upload them to your server or save them to your device. Open Settings to grant {applicationName} read and write access to your camera.',
                }, {applicationName}),
            },
            storage: {
                title: formatMessage(
                    {
                        id: 'mobile.storage_permission_denied_title',
                        defaultMessage:
                            '{applicationName} would like to access your files',
                    },
                    {applicationName},
                ),
                text: formatMessage({
                    id: 'mobile.storage_permission_denied_description',
                    defaultMessage:
                        'Upload files to your server. Open Settings to grant {applicationName} Read and Write access to files on this device.',
                }, {applicationName}),
            },
            photo_ios: {
                title: formatMessage(
                    {
                        id: 'mobile.ios.photos_permission_denied_title',
                        defaultMessage:
                            '{applicationName} would like to access your photos',
                    },
                    {applicationName},
                ),
                text: formatMessage({
                    id: 'mobile.ios.photos_permission_denied_description',
                    defaultMessage:
                        'Upload photos and videos to your server or save them to your device. Open Settings to grant {applicationName} Read and Write access to your photo and video library.',
                }, {applicationName}),
            },
            photo_android: {
                title: formatMessage(
                    {
                        id: 'mobile.android.photos_permission_denied_title',
                        defaultMessage:
                            '{applicationName} would like to access your photos',
                    },
                    {applicationName},
                ),
                text: formatMessage({
                    id: 'mobile.android.photos_permission_denied_description',
                    defaultMessage:
                        'Upload photos to your server or save them to your device. Open Settings to grant {applicationName} Read and Write access to your photo library.',
                }, {applicationName}),
            },
        };

        return permissions[source];
    };

    private fileLooksLikeVideo = (file: Asset | DocumentPickerResponse): boolean => {
        const mime = file.type || lookupMimeType(
            ('fileName' in file && file.fileName) ||
            ('name' in file && file.name) ||
            file.uri ||
            '',
        );
        if (mime.startsWith('video/')) {
            return true;
        }
        const name = ('fileName' in file && file.fileName) || ('name' in file && file.name) || '';
        const ext = name.split('.').pop()?.toLowerCase();
        return Boolean(ext && ['mp4', 'mov', 'm4v', 'webm', 'mkv', '3gp'].includes(ext));
    };

    private fileLooksLikeImage = (file: Asset | DocumentPickerResponse): boolean => {
        if (this.fileLooksLikeVideo(file)) {
            return false;
        }
        const mime = file.type || lookupMimeType(
            ('fileName' in file && file.fileName) ||
            ('name' in file && file.name) ||
            file.uri ||
            '',
        );
        if (mime.startsWith('image/')) {
            return true;
        }
        const name = ('fileName' in file && file.fileName) || ('name' in file && file.name) || '';
        const ext = name.split('.').pop()?.toLowerCase();
        return Boolean(ext && ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'tiff'].includes(ext));
    };

    private mediaExportMessages = () => ({
        exporting: this.intl.formatMessage({
            id: 'mobile.media_export.exporting',
            defaultMessage: 'Exporting…',
        }),
        preparing: this.intl.formatMessage({
            id: 'mobile.media_export.preparing',
            defaultMessage: 'Preparing…',
        }),
        progressLabel: this.intl.formatMessage({
            id: 'mobile.media_export.progress_label',
            defaultMessage: 'Progress',
        }),
    });

    /**
     * Runs optional native video/image compression then extractFileInfo.
     * Full-screen export UI is skipped when draftVideoContext is set (inline draft progress instead).
     *
     * Compression runs in native code (react-native-compressor); the JS thread only awaits and
     * forwards progress — keep placeholder/overlay updates light to avoid frame drops.
     *
     * @param compressChatVideos When true, chat video compression runs (Vision in-app recorder only).
     */
    private prepareFileUpload = async (
        files: Array<Asset | DocumentPickerResponse>,
        draftVideoContext?: DraftVideoPrepareContext,
        compressChatVideos = false,
    ) => {
        // 等待动画完成，超时 300ms（避免录音等操作后 InteractionManager 长时间阻塞）
        await Promise.race([
            new Promise<void>((resolve) => {
                InteractionManager.runAfterInteractions(() => resolve());
            }),
            new Promise<void>((resolve) => {
                setTimeout(() => resolve(), 300);
            }),
        ]);

        const {exporting, progressLabel} = this.mediaExportMessages();
        const hasVideoFiles = files.some((f) => this.fileLooksLikeVideo(f));
        const needsVideoCompress = ENABLE_VIDEO_COMPRESS && compressChatVideos && hasVideoFiles;
        const hasImageFiles = files.some((f) => this.fileLooksLikeImage(f));
        const needsImageCompress = ENABLE_IMAGE_COMPRESS && hasImageFiles;
        const showExportOverlay = !draftVideoContext && (needsVideoCompress || needsImageCompress);

        let exportOverlayShown = false;
        let filesToExtract = files;
        if (showExportOverlay) {
            showVideoCompressOverlay(exporting, progressLabel);
            exportOverlayShown = true;
        }

        const hideExportOverlayIfNeeded = async () => {
            if (!exportOverlayShown) {
                return;
            }
            exportOverlayShown = false;
            await hideVideoCompressOverlay();
        };

        try {
            if (needsVideoCompress) {
                try {
                    const next: Array<Asset | DocumentPickerResponse> = [];
                    for (const f of filesToExtract) {
                        if (this.fileLooksLikeVideo(f)) {
                            const clientId = draftVideoContext?.clientId;
                            const isAborted = clientId ? () => isDraftVideoProcessingAborted(clientId) : undefined;
                            // Sequential compression avoids high memory use when multiple large videos are attached.
                            // eslint-disable-next-line no-await-in-loop
                            next.push(await compressChatVideoAsset(f, {
                                isAborted,
                                onProgress: draftVideoContext?.onCompressProgress,
                            }));
                            await new Promise<void>((r) => setImmediate(r));
                        } else {
                            next.push(f);
                        }
                    }
                    filesToExtract = next;
                } catch (e) {
                    logError('[FilePickerUtil.prepareFileUpload] video compression batch failed', e);
                }
            }

            if (draftVideoContext && isDraftVideoProcessingAborted(draftVideoContext.clientId)) {
                return;
            }

            if (needsImageCompress) {
                debugLog('FILE', `[prepareFileUpload] starting image compression for ${filesToExtract.length} files`);
                try {
                    const next: Array<Asset | DocumentPickerResponse> = [];
                    for (let i = 0; i < filesToExtract.length; i++) {
                        const f = filesToExtract[i];
                        if (this.fileLooksLikeImage(f)) {
                            debugLog('FILE', `[prepareFileUpload] compressing image ${i + 1}/${filesToExtract.length}: ${f.fileName || 'unknown'}`);
                            const clientId = draftVideoContext?.clientId;
                            const isAborted = clientId ? () => isDraftVideoProcessingAborted(clientId) : undefined;

                            // 添加超时机制：如果压缩超过 10 秒，跳过压缩
                            let compressedFile: Asset | DocumentPickerResponse;
                            try {
                                compressedFile = await Promise.race([
                                    compressChatImageAsset(f, {
                                        isAborted,
                                        onProgress: draftVideoContext?.onCompressProgress,
                                    }),
                                    new Promise<Asset | DocumentPickerResponse>((_, reject) => {
                                        setTimeout(() => reject(new Error('Image compression timeout')), 10000);
                                    }),
                                ]);
                                debugLog('FILE', '[prepareFileUpload] image compression complete');
                            } catch (compressError) {
                                debugLog('FILE', `[prepareFileUpload] compression failed, using original: ${compressError instanceof Error ? compressError.message : String(compressError)}`);
                                compressedFile = f; // 压缩失败时使用原图
                            }

                            next.push(compressedFile);
                            await new Promise<void>((r) => setImmediate(r));
                        } else {
                            next.push(f);
                        }
                    }
                    filesToExtract = next;
                    debugLog('FILE', `[prepareFileUpload] all images compressed, ${next.length} files ready`);
                } catch (e) {
                    logError('[FilePickerUtil.prepareFileUpload] image compression batch failed', e);
                    debugLog('FILE', `[prepareFileUpload] image compression ERROR: ${e instanceof Error ? e.message : String(e)}`);
                }
            }

            if (draftVideoContext && isDraftVideoProcessingAborted(draftVideoContext.clientId)) {
                debugLog('FILE', '[prepareFileUpload] video processing aborted');
                return;
            }

            debugLog('FILE', '[prepareFileUpload] waiting for InteractionManager (timeout: 300ms)...');
            await Promise.race([
                new Promise<void>((resolve) => {
                    InteractionManager.runAfterInteractions(() => resolve());
                }),
                new Promise<void>((resolve) => {
                    setTimeout(() => {
                        debugLog('FILE', '[prepareFileUpload] InteractionManager timeout, continuing...');
                        resolve();
                    }, 300);
                }),
            ]);
            debugLog('FILE', `[prepareFileUpload] calling extractFileInfo for ${filesToExtract.length} files`);
            const out = await extractFileInfo(filesToExtract);
            debugLog('FILE', `[prepareFileUpload] extractFileInfo returned ${out.length} files`);

            if (draftVideoContext) {
                if (isDraftVideoProcessingAborted(draftVideoContext.clientId)) {
                    return;
                }
                if (out.length > 0 && out[0]) {
                    await hideExportOverlayIfNeeded();
                    out[0].clientId = draftVideoContext.clientId;
                    dismissBottomSheet();
                    draftVideoContext.bridge.completeVideoProcessing(draftVideoContext.clientId, out);
                } else {
                    draftVideoContext.bridge.removeVideoPlaceholder(draftVideoContext.clientId);
                }
                return;
            }

            if (out.length > 0) {
                debugLog('FILE', `[prepareFileUpload] calling uploadFiles with ${out.length} files`);
                await hideExportOverlayIfNeeded();
                dismissBottomSheet();
                this.uploadFiles(out);
                debugLog('FILE', '[prepareFileUpload] uploadFiles called successfully');
            } else {
                debugLog('FILE', '[prepareFileUpload] no files to upload');
            }
        } finally {
            await hideExportOverlayIfNeeded();
        }
    };

    private getPermissionDeniedMessage = (source?: PermissionSource) => {
        const sources = ['camera', 'storage'];
        const deniedSource: PermissionSource = Platform.select({android: 'photo_android', ios: 'photo_ios'})!;
        const msgForSource = source && sources.includes(source) ? source : deniedSource;

        return this.getPermissionMessages(msgForSource);
    };

    private getFilesFromResponse = async (response: ImagePickerResponse): Promise<Asset[]> => {
        if (!response?.assets?.length) {
            logWarning('no assets in response');
            return [];
        }

        const files: Asset[] = [];

        await Promise.all((response.assets.map(async (file) => {
            if (Platform.OS === 'ios') {
                files.push(file);
            } else if (file.uri) {
                const uri = await RNUtils.getRealFilePath(file.uri);
                const type = file.type || lookupMimeType(uri);
                let fileName = file.fileName;
                if (type.includes('video/') && uri) {
                    fileName = safeDecodeURIComponent(uri.split('\\').pop()?.split('/').pop() || '');
                }

                if (uri) {
                    files.push({...file, fileName, uri, type, width: file.width, height: file.height});
                } else {
                    logWarning('attaching file reponse return empty uri', file);
                }
            }
        })));

        return files;
    };

    private hasPhotoPermission = async (source: PermissionSource) => {
        let permissionRequest;

        const targetSource = Platform.select({
            ios: source === 'camera' ? Permissions.PERMISSIONS.IOS.CAMERA : Permissions.PERMISSIONS.IOS.PHOTO_LIBRARY,
            default: Permissions.PERMISSIONS.ANDROID.CAMERA,
        });

        const hasPhotoLibraryPermission = await Permissions.check(targetSource);

        switch (hasPhotoLibraryPermission) {
            case Permissions.RESULTS.DENIED:
                permissionRequest = await Permissions.request(targetSource);
                return permissionRequest === Permissions.RESULTS.GRANTED;
            case Permissions.RESULTS.BLOCKED: {
                const grantOption = {
                    text: this.intl.formatMessage({
                        id: 'mobile.permission_denied_retry',
                        defaultMessage: 'Settings',
                    }),
                    onPress: () => Permissions.openSettings(),
                };

                const {title, text} = this.getPermissionDeniedMessage(source);

                Alert.alert(title, text, [
                    grantOption,
                    {
                        text: this.intl.formatMessage({
                            id: 'mobile.permission_denied_dismiss',
                            defaultMessage: "Don't Allow",
                        }),
                    },
                ]);
                return false;
            }
            default: return true;
        }
    };

    private hasStoragePermission = async () => {
        if (Platform.OS === 'android' && Platform.Version < 32) {
            const storagePermission = Permissions.PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE;
            let permissionRequest;
            const hasPermissionToStorage = await Permissions.check(storagePermission);
            switch (hasPermissionToStorage) {
                case Permissions.RESULTS.DENIED:
                    permissionRequest = await Permissions.request(storagePermission);
                    return permissionRequest === Permissions.RESULTS.GRANTED;
                case Permissions.RESULTS.BLOCKED: {
                    const {title, text} = this.getPermissionDeniedMessage();

                    Alert.alert(title, text, [
                        {
                            text: this.intl.formatMessage({
                                id: 'mobile.permission_denied_dismiss',
                                defaultMessage: "Don't Allow",
                            }),
                        },
                        {
                            text: this.intl.formatMessage({
                                id: 'mobile.permission_denied_retry',
                                defaultMessage: 'Settings',
                            }),
                            onPress: () => Linking.openSettings(),
                        },
                    ]);
                    return false;
                }
                default: return true;
            }
        }

        return true;
    };

    private hasWriteStoragePermission = async () => {
        if (Platform.OS === 'android' && Platform.Version <= 28) {
            const storagePermission = Permissions.PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE;
            let permissionRequest;
            const hasPermissionToStorage = await Permissions.check(storagePermission);
            switch (hasPermissionToStorage) {
                case Permissions.RESULTS.DENIED:
                    permissionRequest = await Permissions.request(storagePermission);
                    return permissionRequest === Permissions.RESULTS.GRANTED;
                case Permissions.RESULTS.BLOCKED: {
                    const {title, text} = this.getPermissionDeniedMessage('storage');

                    Alert.alert(title, text, [
                        {
                            text: this.intl.formatMessage({
                                id: 'mobile.permission_denied_dismiss',
                                defaultMessage: "Don't Allow",
                            }),
                        },
                        {
                            text: this.intl.formatMessage({
                                id: 'mobile.permission_denied_retry',
                                defaultMessage: 'Settings',
                            }),
                            onPress: () => Linking.openSettings(),
                        },
                    ]);
                    return false;
                }
                default: return true;
            }
        }

        return true;
    };

    private buildUri = async (doc: DocumentPickerResponse) => {
        let uri: string = doc.fileCopyUri || doc.uri;

        if (Platform.OS === 'android') {
            if (doc.fileCopyUri) {
                uri = doc.fileCopyUri;
            } else {
                // For android we need to retrieve the realPath in case the file being imported is from the cloud
                const newUri = await RNUtils.getRealFilePath(doc.uri);
                if (newUri == null) {
                    return {doc: undefined};
                }

                uri = newUri;
            }
        }

        doc.uri = uri;
        return {doc};
    };

    private documentPickerResponseToAsset = (doc: DocumentPickerResponse): Asset => {
        const uri = doc.uri;
        return {
            uri,
            type: doc.type || lookupMimeType(uri) || undefined,
            fileName: doc.name || undefined,
        };
    };

    private visionVideoToAsset = (video: VideoFile): Asset => {
        const path = video.path;
        const uri = path.startsWith('file://') ? path : `file://${path}`;
        const ext = Platform.OS === 'ios' ? 'mov' : 'mp4';
        const mime = Platform.OS === 'ios' ? 'video/quicktime' : 'video/mp4';
        return {
            uri,
            type: mime,
            fileName: `chat-video-${Date.now()}.${ext}`,
            duration: video.duration,
            width: video.width,
            height: video.height,
        };
    };

    private handleVisionCameraVideoRecorded = async (video: VideoFile) => {
        console.log('[FilePickerUtil] handleVisionCameraVideoRecorded called', {
            videoPath: video.path,
            videoDuration: video.duration,
            videoWidth: video.width,
            videoHeight: video.height,
        });
        const asset = this.visionVideoToAsset(video);
        console.log('[FilePickerUtil] visionVideoToAsset result', {
            uri: asset.uri,
            type: asset.type,
            fileName: asset.fileName,
        });

        // Always direct upload (auto-send), same as photo capture
        console.log('[FilePickerUtil] calling prepareFileUpload for video');
        await this.prepareFileUpload([asset], undefined, true);
        console.log('[FilePickerUtil] prepareFileUpload completed');
    };

    /**
     * Photo-only or video without draft placeholder bridge (system camera fallback).
     */
    private handlePickedCameraAssetsWithoutDraftPlaceholder = async (files: Asset[]): Promise<void> => {
        await this.prepareFileUpload(files, undefined, false);
    };

    /**
     * 【拍照卡死修复】app 内相机拍照（vision-camera，与录制同一页面）。
     * 系统相机 launchCamera 会启动原生 Activity 暂停/恢复 RN 应用，
     * 部分设备返回后 app 假死（拍照/取消均复现）；app 内相机全程不离开
     * 前台，从机制上避开该问题。照片走与系统相机拍照相同的压缩+乐观发送管线。
     */
    attachPhotoFromVisionCamera = async () => {
        const hasCameraPermission = await this.hasPhotoPermission('camera');

        let hasWriteToStoragePermission = true;
        if (Platform.OS === 'android' && Platform.Version <= 28) {
            hasWriteToStoragePermission = await this.hasWriteStoragePermission();
        }

        if (hasCameraPermission && hasWriteToStoragePermission) {
            showDraftVideoRecorderModal({
                mode: 'photo',
                onPhotoTaken: (photo) => {
                    Promise.resolve(this.handleVisionCameraPhotoTaken(photo)).catch((error) => {
                        logError('[FilePickerUtil] handleVisionCameraPhotoTaken error:', error);
                    });
                },
            });
        }
    };

    private handleVisionCameraPhotoTaken = async (photo: PhotoFile) => {
        debugLog('FILE', `[handleVisionCameraPhotoTaken] path=${photo.path}, ${photo.width}x${photo.height}`);
        const path = photo.path.startsWith('file://') ? photo.path : `file://${photo.path}`;
        const asset: Asset = {
            uri: path,
            type: 'image/jpeg',
            fileName: `chat-photo-${Date.now()}.jpg`,
            width: photo.width,
            height: photo.height,
        };

        // 与系统相机拍照一致：直接进入压缩 + 乐观发送管线
        await this.handlePickedCameraAssetsWithoutDraftPlaceholder([asset]);
    };

    attachFileFromCamera = async (customOptions?: CameraOptions) => {
        debugLog('FILE', '[attachFileFromCamera] called');
        let options = customOptions;
        if (!options) {
            options = {
                quality: ENABLE_IMAGE_COMPRESS ? 0.8 : 1,
                videoQuality: 'high',
                mediaType: 'photo',
                saveToPhotos: false,
            };
        }

        const hasCameraPermission = await this.hasPhotoPermission('camera');
        debugLog('FILE', `[attachFileFromCamera] hasCameraPermission=${hasCameraPermission}`);

        let hasWriteToStoragePermission = true;
        if (Platform.OS === 'android' && Platform.Version <= 28) {
            hasWriteToStoragePermission = await this.hasWriteStoragePermission();
        }

        debugLog('FILE', `[attachFileFromCamera] launching camera, options: quality=${options.quality}, mediaType=${options.mediaType}`);

        if (hasCameraPermission && hasWriteToStoragePermission) {
            launchCamera(options, async (response: ImagePickerResponse) => {
                StatusBar.setHidden(false);
                debugLog('FILE', `[attachFileFromCamera] response: errorCode=${response.errorCode || 'none'}, didCancel=${Boolean(response.didCancel)}, assets=${response.assets?.length || 0}`);

                if (response.errorCode || response.didCancel) {
                    return;
                }

                const files = await this.getFilesFromResponse(response);
                debugLog('FILE', `[attachFileFromCamera] extracted ${files.length} files, first uri=${files[0]?.uri || 'none'}, size=${files[0]?.fileSize || 'unknown'}`);
                if (!files.length) {
                    return;
                }

                // All files (images and videos): direct upload (auto-send, like photo gallery)
                await this.handlePickedCameraAssetsWithoutDraftPlaceholder(files);
            });
        }
    };

    attachVideoFromVisionRecorder = async () => {
        const hasCameraPermission = await this.hasPhotoPermission('camera');

        let hasWriteToStoragePermission = true;
        if (Platform.OS === 'android' && Platform.Version <= 28) {
            hasWriteToStoragePermission = await this.hasWriteStoragePermission();
        }

        if (hasCameraPermission && hasWriteToStoragePermission) {
            console.log('[FilePickerUtil] showing draft video recorder modal');
            showDraftVideoRecorderModal({
                onVideoRecorded: (video) => {
                    console.log('[FilePickerUtil] onVideoRecorded callback called', {
                        videoPath: video.path,
                        videoDuration: video.duration,
                    });
                    Promise.resolve(this.handleVisionCameraVideoRecorded(video)).catch((error) => {
                        console.error('[FilePickerUtil] handleVisionCameraVideoRecorded error:', error);
                    });
                },
            });
        }
    };

    attachFileFromFiles = async (browseFileType?: string, allowMultiSelection = false) => {
        const hasPermission = await this.hasStoragePermission();
        const fileType = browseFileType ?? Platform.select({ios: 'public.item', default: '*/*'});

        if (hasPermission) {
            try {
                const docResponse = (await DocumentPicker.pick({allowMultiSelection, type: [fileType], copyTo: 'cachesDirectory'}));
                const proDocs = docResponse.map(async (d: DocumentPickerResponse) => {
                    const {doc} = await this.buildUri(d);
                    return doc;
                });

                const docs = (await Promise.all(proDocs)).filter(
                    (item): item is DocumentPickerResponse => item !== undefined,
                );

                if (!docs.length) {
                    return {error: undefined};
                }

                // All files: direct upload (auto-send, like photo gallery)
                await this.prepareFileUpload(docs);
                return {error: undefined};
            } catch (error) {
                return {error};
            }
        }

        return {error: 'no permission'};
    };

    attachFileFromPhotoGallery = async (selectionLimit = 1) => {
        debugLog('FILE', `[attachFileFromPhotoGallery] called with selectionLimit=${selectionLimit}`);
        const options: ImageLibraryOptions = {
            quality: ENABLE_IMAGE_COMPRESS ? 0.8 : 1,
            mediaType: 'mixed',
            includeBase64: false,
            selectionLimit,
        };

        const hasPermission = await this.hasPhotoPermission('photo');
        debugLog('FILE', `[attachFileFromPhotoGallery] hasPermission=${hasPermission}`);
        if (hasPermission) {
            debugLog('FILE', '[attachFileFromPhotoGallery] launching image library');
            launchImageLibrary(options, async (response: ImagePickerResponse) => {
                debugLog('FILE', `[attachFileFromPhotoGallery] response received: hasError=${Boolean(response.errorMessage)}, didCancel=${response.didCancel}, assetsCount=${response.assets?.length || 0}`);
                StatusBar.setHidden(false);
                if (response.errorMessage || response.didCancel) {
                    logWarning('Attach failed', response.errorMessage || (response.didCancel ? 'cancelled' : ''));
                    debugLog('FILE', `[attachFileFromPhotoGallery] attach failed: ${response.errorMessage || 'cancelled'}`);
                    return;
                }

                const files = await this.getFilesFromResponse(response);
                debugLog('FILE', `[attachFileFromPhotoGallery] extracted ${files.length} files`);
                if (!files.length) {
                    debugLog('FILE', '[attachFileFromPhotoGallery] no files extracted, exiting');
                    return;
                }

                // All files (images and videos): direct upload (auto-send)
                debugLog('FILE', `[attachFileFromPhotoGallery] preparing ${files.length} files for upload`);
                await this.prepareFileUpload(files);
                debugLog('FILE', '[attachFileFromPhotoGallery] files prepared');
            });
        }
    };
}
