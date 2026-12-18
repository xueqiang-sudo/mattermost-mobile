// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {type ComponentProps} from 'react';
import {defineMessage} from 'react-intl';

import Tag from './base_tag';

const aiMessage = defineMessage({
    id: 'post_info.ai',
    defaultMessage: '由AI生成',
});

type AiTagProps = Omit<ComponentProps<typeof Tag>, 'message' | 'icon' | 'type'>;

/** AI 生成内容标识：OpenSquilla 机器人回复带 props.ai_generated 时显示 */
const AiTag = ({
    size,
    testID,
}: AiTagProps) => {
    return (
        <Tag
            message={aiMessage}
            testID={testID}
            uppercase={true}
            size={size}
        />
    );
};

export default AiTag;
