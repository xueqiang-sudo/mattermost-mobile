// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {OptionsModalPresentationStyle} from 'react-native-navigation';

import {Screens} from '@constants';
import {showModal} from '@screens/navigation';

import type {PhotoFile, VideoFile} from 'react-native-vision-camera';

export type DraftVideoRecorderPassProps = {

    /** 录像模式（默认）：录制完成后回调 */
    onVideoRecorded?: (video: VideoFile) => void;

    /** 拍照模式：拍完照片后回调（app 内相机，不经过系统相机 Activity） */
    onPhotoTaken?: (photo: PhotoFile) => void;

    /** photo = 拍照模式（快门拍照）；缺省 = 录像模式 */
    mode?: 'photo' | 'video';
};

export function showDraftVideoRecorderModal(passProps: DraftVideoRecorderPassProps) {
    showModal(Screens.DRAFT_VIDEO_RECORDER, '', passProps, {
        modalPresentationStyle: OptionsModalPresentationStyle.fullScreen,
        layout: {
            backgroundColor: 'transparent',
            componentBackgroundColor: 'transparent',
        },
        statusBar: {
            visible: true,
            drawBehind: true,
            backgroundColor: 'transparent',
        },
        topBar: {
            visible: false,
        },
        modal: {
            swipeToDismiss: false,
        },
        hardwareBackButton: {
            dismissModalOnPress: false,
        },
    });
}
