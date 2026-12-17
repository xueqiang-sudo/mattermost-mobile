// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React from 'react';
import {defineMessage} from 'react-intl';

import Tag, {AiTag, BotTag, GuestTag} from '@components/tag';

type HeaderTagProps = {
    isAutomation?: boolean;
    isAutoResponder?: boolean;
    isAiGenerated?: boolean;
    showGuestTag?: boolean;
}

const autoResponderMessage = defineMessage({id: 'post_info.auto_responder', defaultMessage: 'Automatic Reply'});

const HeaderTag = ({
    isAutomation, isAutoResponder, isAiGenerated, showGuestTag,
}: HeaderTagProps) => {
    if (isAiGenerated) {
        // AI 生成标识优先于 BOT 标签（OpenSquilla 机器人回复 props.ai_generated）
        return (
            <AiTag testID='post_header.ai.tag'/>
        );
    } else if (isAutomation) {
        return (
            <BotTag testID='post_header.bot.tag'/>
        );
    } else if (showGuestTag) {
        return (
            <GuestTag testID='post_header.guest.tag'/>
        );
    } else if (isAutoResponder) {
        return (
            <Tag
                message={autoResponderMessage}
                testID='post_header.auto_responder.tag'
                uppercase={true}
            />
        );
    }

    return null;
};

export default HeaderTag;
