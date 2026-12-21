// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

type TeamMembership = {
    id?: string;
    mention_count: number;
    msg_count: number;
    team_id: string;
    user_id: string;
    roles: string;
    delete_at: number;
    scheme_user: boolean;
    scheme_admin: boolean;
};

type TeamMemberWithError = {
    member: TeamMembership;
    user_id: string;
    error?: ApiError;
}

type TeamInviteWithError = {
    email: string;
    error?: ApiError;
}

type TeamType = 'O' | 'I';

type Team = {
    id: string;
    create_at: number;

    /** Mattermost server may return creator_id for the team creator */
    creator_id?: string;
    update_at: number;
    delete_at: number;
    display_name: string;
    name: string;
    description: string;
    email: string;
    type: TeamType;
    company_name: string;
    allowed_domains: string;
    invite_id: string;
    allow_open_invite: boolean;
    scheme_id: string;
    group_constrained: boolean|null;
    last_team_icon_update: number;
    /** fork 自定义：ERP 实例凭证（collab 团队存的是 collab 共享站点凭证） */
    erp_address?: string;
    erp_api_key?: string;
    erp_api_secret?: string;
    /** fork 自定义：团队后端是 collab 共享站点（判定 ERP 团队时必须排除） */
    is_collab?: boolean;
};

type TeamsState = {
    currentTeamId: string;
    teams: Dictionary<Team>;
    myMembers: Dictionary<TeamMembership>;
    membersInTeam: any;
    stats: any;
    groupsAssociatedToTeam: any;
    totalCount: number;
};
