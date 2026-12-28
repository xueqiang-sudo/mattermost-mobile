// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {defineMessages, useIntl} from 'react-intl';
import {Keyboard, Text, TextInput, TouchableOpacity, View} from 'react-native';

import {debugLog} from '@store/debug_log';
import {appEntry} from '@actions/remote/entry';
import {doPing} from '@actions/remote/general';
import {sendAccountCode, verifyAccountCode} from '@actions/remote/plugin_gateway';
import {retryInitialTeamAndChannel} from '@actions/remote/retry';
import {login, userPwdLoginAPI} from '@actions/remote/session';
import {fetchConfigAndLicense} from '@actions/remote/systems';
import Button from '@components/button';
import {CustomInputModal, useCustomInputModal} from '@components/custom_input_modal';
import FloatingTextInput from '@components/floating_input/floating_text_input_label';
import {useAvoidKeyboard} from '@hooks/device';
import {usePreventDoubleTap} from '@hooks/utils';
import {prepareJPushAfterLogin} from '@init/launch';
import DatabaseManager from '@database/manager';
import {getAutoClient, NetworkManager} from '@managers/network_manager';
import {queryMyTeams} from '@queries/servers/team';
import {resetToHome} from '@screens/navigation';
import EphemeralStore from '@store/ephemeral_store';
import {setTeamLoading} from '@store/team_load_store';
import {requestBatteryOptimizationExemption} from '@utils/battery_optimization';
import {getFullErrorMessage} from '@utils/errors';
import {checkPhoneRule, emailFormatUsername, formatPhone, isPhoneNumber, splitPhone} from '@utils/form-rule';
import {isEmail} from '@utils/helpers';
import {logError, logInfo} from '@utils/log';
import {canReceiveNotifications} from '@utils/push_proxy';
import {changeOpacity, makeStyleSheetFromTheme} from '@utils/theme';

import PhoneInput from './PhoneInput';

import type ClientError from '@client/rest/error';
import type {LaunchProps} from '@typings/launch';
import type {KeyboardAwareScrollView} from 'react-native-keyboard-aware-scroll-view';

interface PhoneLoginProps extends LaunchProps {
    keyboardAwareRef: React.RefObject<KeyboardAwareScrollView>;
    theme: Theme;
    serverUrl: string;
}

const hitSlop = {top: 8, right: 8, bottom: 8, left: 8};

const getStyleSheet = makeStyleSheetFromTheme((theme: Theme) => ({
    container: {
        width: '100%',
        maxWidth: 400,
        gap: 24,
    },
    loginButtonContainer: {
        marginTop: 20,
        width: '100%',
    },
    endAdornment: {
        top: 2,
    },
    phoneInputContainer: {
        position: 'relative',
        width: '100%',
    },
    verifyAccountCodeContainer: {
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center',
        width: '100%',
    },
    verifyAccountCodeInput: {
        flex: 1,
        minHeight: 56,
        maxHeight: 56,
    },
    getCodeButton: {
        height: 50,
        marginTop: -4,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.buttonBg,
        justifyContent: 'center',
        alignItems: 'center',
        minWidth: 120,
    },
    getCodeButtonText: {
        color: theme.buttonBg,
        fontSize: 14,
        fontWeight: '600',
    },
    getCodeButtonDisabled: {
        borderColor: changeOpacity(theme.buttonBg, 0.5),
    },
    getCodeButtonTextDisabled: {
        color: changeOpacity(theme.buttonBg, 0.5),
    },
    errorText: {
        color: theme.errorTextColor,
        fontSize: 14,
        marginTop: 8,
        textAlign: 'center',
    },
    modalContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: changeOpacity(theme.centerChannelColor, 0.5),
    },
    modalContent: {
        backgroundColor: theme.centerChannelBg,
        borderRadius: 12,
        padding: 24,
        width: '80%',
        maxHeight: '60%',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        marginBottom: 16,
        color: theme.centerChannelColor,
        textAlign: 'center',
    },
    countryItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: changeOpacity(theme.centerChannelColor, 0.1),
    },
    countryName: {
        fontSize: 16,
        color: theme.centerChannelColor,
    },
    countryCode: {
        fontSize: 16,
        color: changeOpacity(theme.centerChannelColor, 0.6),
    },
}));

const messages = defineMessages({
    signIn: {
        id: 'login.signIn',
        defaultMessage: 'Log In',
    },
    signingIn: {
        id: 'login.signingIn',
        defaultMessage: 'Logging In',
    },
    verificationCode: {
        id: 'login.verificationCode',
        defaultMessage: 'Verification Code',
    },
    getCode: {
        id: 'login.getCode',
        defaultMessage: 'Get Code',
    },
    sendingCode: {
        id: 'login.sendingCode',
        defaultMessage: 'Sending...',
    },
    enterNickname: {
        id: 'login.enterNickname',
        defaultMessage: 'Enter Nickname',
    },
    nicknamePlaceholder: {
        id: 'login.nicknamePlaceholder',
        defaultMessage: 'Please enter your nickname',
    },
    confirm: {
        id: 'common_modal.confirm',
        defaultMessage: 'Confirm',
    },
});

const PhoneLoginForm = ({
    extra,
    keyboardAwareRef,
    launchError,
    launchType,
    theme,
    serverUrl,
}: PhoneLoginProps) => {
    const styles = getStyleSheet(theme);
    const codeRef = useRef<TextInput>(null);
    const intl = useIntl();

    // 状态管理
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [isGettingCode, setIsGettingCode] = useState<boolean>(false);
    const [error, setError] = useState<string | undefined>();
    const [loginId, setLoginId] = useState<string>('');
    const [isPhoneInput, setIsPhoneInput] = useState<boolean>(true);
    const [verificationCode, setVerificationCode] = useState<string>('');
    const [countdown, setCountdown] = useState<number>(0);
    const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    useAvoidKeyboard(keyboardAwareRef);

    // 使用自定义输入对话框 hook
    const {
        visible: showNicknameModal,
        options,
        showModal,
        handleConfirm,
        handleCancel,
    } = useCustomInputModal();

    // 显示昵称输入对话框并返回 Promise
    const showNicknameInput = useCallback((): Promise<string | null> => {
        return showModal({
            title: intl.formatMessage(messages.enterNickname),
            placeholder: intl.formatMessage(messages.nicknamePlaceholder),
            confirmContent: intl.formatMessage(messages.confirm),
            showCancelButton: true,
            cancelContent: intl.formatMessage({id: 'login.nickname.cancel', defaultMessage: '取消'}),
        });
    }, [showModal, intl]);

    const goToHome = useCallback(async (loginError?: unknown) => {
        const hasError = launchError || Boolean(loginError);
        await prepareJPushAfterLogin(serverUrl);
        // 先同步服务器数据（打开 WebSocket、获取配置等），再进入 Home
        await appEntry(serverUrl);

        // 登录成功后请求电池优化白名单（仅首次弹出，已加入则跳过）。
        // 小米 MIUI 等 ROM 的激进省电策略会导致 WebSocket 断连和
        // WatermelonDB observer 延迟，加入白名单可显著改善稳定性。
        requestBatteryOptimizationExemption().catch(() => {});

        resetToHome({extra, launchError: hasError, launchType, serverUrl});
    }, [extra, launchError, launchType, serverUrl]);

    // const check = useCallback(async () => {
    //     const result = await doPing(serverUrl, true);
    //     if (result.error) {

    //     }

    //     const data = await fetchConfigAndLicense(server.url, true);
    //     if (data.error) {
    //         alertServerError(intl, data.error);
    //         callback?.();
    //         return;
    //     }
    // }, [serverUrl])

    // 手机号变化时重置倒计时
    useEffect(() => {
        if (countdown > 0 && countdownTimerRef.current) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
            setCountdown(0);
        }
    }, [loginId]); // eslint-disable-line react-hooks/exhaustive-deps

    // 组件卸载时清理计时器
    useEffect(() => {
        return () => {
            if (countdownTimerRef.current) {
                clearInterval(countdownTimerRef.current);
            }
        };
    }, []);

    // 获取验证码
    const getVerificationCode = useCallback(async () => {
        const normalizedLoginId = isPhoneInput ? loginId : loginId.trim();
        setIsGettingCode(true);
        setError(undefined);

        logInfo(`getVerificationCode ${isPhoneInput ? 'phone' : 'email'} normalizedLoginId: ${normalizedLoginId}`);
        try {
            // 调用获取验证码 API
            logInfo('getVerificationCode sendAccountCode:', normalizedLoginId);
            const res = await sendAccountCode(serverUrl, normalizedLoginId);
            // 安全地访问 test_code 字段
            const testCode = res && typeof res === 'object' && 'test_code' in res ? res.test_code : '';
            setVerificationCode(testCode || ''); // 这里的 code 正常不会有，这里是为了如果后端模拟发送，则返回结果里面携带模拟的验证码

            // 开始倒计时
            if (countdownTimerRef.current) {
                clearInterval(countdownTimerRef.current);
            }
            setCountdown(60); // 60秒倒计时
            countdownTimerRef.current = setInterval(() => {
                setCountdown((prevCountdown) => {
                    if (prevCountdown <= 1) {
                        if (countdownTimerRef.current) {
                            clearInterval(countdownTimerRef.current);
                            countdownTimerRef.current = null;
                        }
                        return 0;
                    }
                    return prevCountdown - 1;
                });
            }, 1000);

        } catch (loginError) {
            const errMsg = getFullErrorMessage(loginError);
            if ((loginError as ClientError).server_error_id === 'com.mattermost.sms-gateway' && (loginError as ClientError).message === 'Too many requests') {
                setError(intl.formatMessage({
                    id: 'login.error_too_many_requests',
                    defaultMessage: 'Too many requests, please try again later',
                }));
            } else {
                logError('error on getVerificationCode', errMsg);
                setError(errMsg);
            }
        } finally {
            setIsGettingCode(false);
        }
    }, [intl, isPhoneInput, loginId, serverUrl]);

    // 邮箱/手机号验证码登录
    const signInWithCode = useCallback(async () => {
        const isPhoneInputTmp = isPhoneInput;
        const normalizedLoginId = isPhoneInputTmp ? loginId : loginId.trim();
        logInfo(`signInWithCode ${isPhoneInputTmp ? 'phone' : 'email'} normalizedLoginId: ${normalizedLoginId}`);
        setIsLoading(true);
        setError(undefined);

        try {
            // 1. 验证验证码
            debugLog('[Login]', 'step1: verifying code', {account: normalizedLoginId, codeLen: verificationCode.length});
            const verifyData = await verifyAccountCode(serverUrl, normalizedLoginId, verificationCode);
            const token = verifyData.token;
            if (!token) {
                debugLog('[Login]', 'step1 FAILED: no token in response', {verifyData: JSON.stringify(verifyData)});
                throw new Error('No token received');
            }
            debugLog('[Login]', 'step1 OK: got token', {tokenPrefix: token.substring(0, 10) + '...'});

            // 2. ping 服务器并且获取配置
            debugLog('[Login]', 'step2: pinging server');
            const pingResult = await doPing(serverUrl, true);
            if (pingResult.error) {
                debugLog('[Login]', 'step2 FAILED: ping error', {error: String(pingResult.error)});
                throw pingResult.error;
            }
            debugLog('[Login]', 'step2 OK: ping success');
            canReceiveNotifications(serverUrl, pingResult.canReceiveNotifications as string, intl);
            // Use maxRetries=2 to ensure DiagnosticId is fetched reliably, especially on Android
            debugLog('[Login]', 'step2b: fetching config and license');
            const cfgLicenseData = await fetchConfigAndLicense(serverUrl, true, undefined, 2);
            if (cfgLicenseData.error) {
                debugLog('[Login]', 'step2b FAILED: config error', {error: String(cfgLicenseData.error)});
                throw cfgLicenseData.error;
            }
            debugLog('[Login]', 'step2b OK: config fetched');

            // 3. 登录前先获取 username
            debugLog('[Login]', 'step3: getting username');
            let isNeedTryReg = true;
            const apiClient = await getAutoClient(serverUrl);
            let username = isPhoneInputTmp ? formatPhone(normalizedLoginId, true) : emailFormatUsername(normalizedLoginId);
            const usernameTmp = await (isPhoneInputTmp ? apiClient.getUsernameByPhone(normalizedLoginId) : apiClient.getUsernameByEmail(normalizedLoginId));
            if (usernameTmp) { // 已经有用户了，则不需要进行注册
                debugLog('[Login]', 'step3: user exists', {username: usernameTmp});
                logInfo(`${isPhoneInputTmp ? 'phone' : 'email'} username already exists, username: ${usernameTmp}`);
                username = usernameTmp;
                isNeedTryReg = false;
            } else {
                debugLog('[Login]', 'step3: user not found, will try auto-register', {defaultUsername: username});
            }
            logInfo(`signInWithCode ${isPhoneInputTmp ? 'phone' : 'email'} username: ${username}`);

            // 4. 尝试自动创建用户（使用 personal 端点，服务端自动创建团队）
            // 检查是否有邀请链接参数
            const pendingInvite = EphemeralStore.getPendingInviteInfo();
            const invitedBy = pendingInvite?.invitedBy || '';

            if (isNeedTryReg) {
                try {
                    debugLog('[Login]', 'step4: auto-registering user', {account: normalizedLoginId});
                    logInfo(`signInWithCode ${isPhoneInputTmp ? 'phone' : 'email'} try to auto register user (personal), user: ${normalizedLoginId}, invitedBy: ${invitedBy}`);
                    await apiClient.autoRegisterUserPersonal(normalizedLoginId, token, invitedBy || undefined);

                    // 成功创建用户（服务端自动创建个人团队）
                    debugLog('[Login]', 'step4 OK: user created');
                    logInfo('user created successfully with personal team, user: ', normalizedLoginId);
                } catch (createUserError) {
                    if (!((createUserError as ClientError).server_error_id === 'app.user.save.username_exists.app_error')) {
                        debugLog('[Login]', 'step4 FAILED', {error: getFullErrorMessage(createUserError)});
                        throw createUserError;
                    }

                    // 已经创建用户，忽略错误
                    debugLog('[Login]', 'step4: user already exists, ignored');
                    logInfo('user already exists, ignore error, user: ', normalizedLoginId);
                }
            } else {
                debugLog('[Login]', 'step4: skipped (user exists)');
            }

            // 5. 调用登录接口
            // 5.1 调用 userPwdLoginAPI 进行登陆，获取 nickname，如果未获取到，需要让用户输入显示的昵称
            debugLog('[Login]', 'step5: logging in', {username});
            const loginedUser = await userPwdLoginAPI(serverUrl, {ldapOnly: false, loginId: username, password: token});
            let userNickname = loginedUser?.nickname;
            debugLog('[Login]', 'step5 OK: logged in', {hasNickname: Boolean(userNickname)});

            // 5.2 如果未获取到昵称，显示昵称输入对话框
            if (!userNickname) {
                // 显示昵称输入对话框并等待用户输入
                const inputNickname = await showNicknameInput();
                if (!inputNickname) {
                    throw new Error('Nickname is required');
                }

                // 如果用户输入了昵称，更新用户信息
                const updateResult = await apiClient.patchMe({nickname: inputNickname});
                userNickname = updateResult.nickname || inputNickname;

                // 同步更新 loginedUser 对象的昵称，确保后续创建团队时使用正确的昵称
                if (loginedUser) {
                    loginedUser.nickname = userNickname;
                }

                // 调用服务端 API 创建个人团队（使用最新的昵称）
                try {
                    await apiClient.createPersonalTeam();
                } catch (teamErr) {
                    logError('[Login] Failed to create personal team', getFullErrorMessage(teamErr));
                    // 继续登录流程，团队创建失败不是致命错误
                }
            }

            // 5.3 调用 login 接口进行登录，注意需要传递 loginedUser 参数
            const loginResult = await login(serverUrl, {serverDisplayName: userNickname || username, loginId: username, password: token, config: cfgLicenseData.config!, license: cfgLicenseData.license!, loginedUser});
            if (loginResult.error) {
                throw loginResult.error;
            }

            // 登录成功后检查用户是否有 team，没有则创建个人团队
            // (处理老用户被移除 team 后重新登录的情况)
            try {
                const teamsCheck = await apiClient.getMyTeams();
                if (!teamsCheck || teamsCheck.length === 0) {
                    debugLog('[Login]', 'user has no teams, creating personal team');
                    try {
                        await apiClient.createPersonalTeam();
                        debugLog('[Login]', 'personal team created successfully');
                    } catch (teamCreateErr) {
                        debugLog('[Login]', 'failed to create personal team', {error: getFullErrorMessage(teamCreateErr)});
                    }
                }
            } catch (teamsCheckErr) {
                debugLog('[Login]', 'failed to check teams', {error: getFullErrorMessage(teamsCheckErr)});
            }

            // 登录成功 — 处理邀请链接
            const pendingInviteAfterLogin = EphemeralStore.getPendingInviteInfo();

            if (pendingInviteAfterLogin?.inviteId || pendingInviteAfterLogin?.invitedBy) {
                try {
                    const client = await getAutoClient(serverUrl);

                    // Accept contact invitation if invited_by is present
                    if (pendingInviteAfterLogin.invitedBy) {
                        try {
                            await client.acceptInvitation(pendingInviteAfterLogin.invitedBy);
                        } catch (acceptErr) {
                            logError('[Login] Failed to accept contact invitation', getFullErrorMessage(acceptErr));
                        }
                    }

                    // Join team if invite_id is present
                    if (pendingInviteAfterLogin.inviteId) {
                        try {
                            await client.joinTeam(pendingInviteAfterLogin.inviteId, pendingInviteAfterLogin.invitedBy);
                        } catch (joinErr) {
                            logError('[Login] Failed to join team via invite link', getFullErrorMessage(joinErr));
                        }
                    }
                } catch (inviteErr) {
                    logError('[Login] Failed to process invite', getFullErrorMessage(inviteErr));
                }
                EphemeralStore.clearPendingInviteInfo();
            }

            // Fallback: ensure teams & channels are loaded via REST API
            // (WebSocket entry() may not connect fast enough on fresh install)
            // setTeamLoading(true) prevents the 500ms redirect timer in channel_list.tsx
            // from firing while we wait for the REST API response.
            try {
                setTeamLoading(serverUrl, true);
                const retryResult = await retryInitialTeamAndChannel(serverUrl);
                if (retryResult.error) {
                    logInfo('signInWithCode: retryInitialTeamAndChannel failed', getFullErrorMessage(retryResult.error));
                    setTeamLoading(serverUrl, false);
                } else {
                    // Wait for database observable to propagate team data
                    // before clearing loading state. On Android, WatermelonDB
                    // writes can take longer to propagate to observers,
                    // especially on Xiaomi MIUI where I/O scheduling is aggressive.
                    // 15 × 500ms = 7.5s max wait.
                    const database = DatabaseManager.serverDatabases[serverUrl]?.database;
                    if (database) {
                        for (let i = 0; i < 15; i++) {
                            const count = await queryMyTeams(database).fetchCount();
                            if (count > 0) break;
                            await new Promise((r) => setTimeout(r, 500));
                        }
                    }
                    setTeamLoading(serverUrl, false);
                }
            } catch (retryErr) {
                setTeamLoading(serverUrl, false);
                logInfo('signInWithCode: retryInitialTeamAndChannel exception', getFullErrorMessage(retryErr));
            }

            setError(undefined);
            setIsLoading(false);
            await goToHome();
        } catch (loginError) {
            logInfo('error on signInWithCode', getFullErrorMessage(loginError));

            // 受邀制（服务端 EnablePersonalRegistration=false）：未受邀账号的
            // 自动注册被服务端拒绝——提示联系管理员邀请，不裸报服务器错误
            const serverErrorId = (loginError as ClientError).server_error_id;
            if (serverErrorId === 'api.user.create_personal_user.no_invitation.app_error' ||
                serverErrorId === 'api.user.create_personal_user.disabled.app_error') {
                setError(intl.formatMessage({
                    id: 'mobile.invite_only_registration',
                    defaultMessage: '该账号未开通，请联系企业管理员或成员邀请后登录',
                }));
            } else {
                setError(getFullErrorMessage(loginError, intl));
            }
            setIsLoading(false);
        }
    }, [goToHome, intl, isPhoneInput, loginId, serverUrl, showNicknameInput, verificationCode]);

    const preSignIn = usePreventDoubleTap(useCallback(() => {
        Keyboard.dismiss();
        signInWithCode();
    }, [signInWithCode]));

    const preGetCode = usePreventDoubleTap(useCallback(() => {
        Keyboard.dismiss();
        getVerificationCode();
    }, [getVerificationCode]));

    const onLoginIdChange = useCallback((text: string) => {
        setLoginId(text);
        setError(undefined);
    }, []);

    const onInputTypeChange = useCallback((isPhone: boolean) => {
        setIsPhoneInput(isPhone);
        setError(undefined);
    }, []);

    const onCodeChange = useCallback((text: string) => {
        setVerificationCode(text);
        setError(undefined);
    }, []);

    const onCodeInputSubmitting = useCallback(() => {
        preSignIn();
    }, [preSignIn]);

    // 获取验证码按钮文本
    const getCodeButtonText = useCallback(() => {
        if (isGettingCode) {
            return intl.formatMessage(messages.sendingCode);
        }
        if (countdown > 0) {
            return `${countdown}s`;
        }
        return intl.formatMessage(messages.getCode);
    }, [isGettingCode, countdown, intl]);

    const isLoginIdValid = useCallback(() => {
        if (!loginId) {
            return false;
        }
        if (isPhoneInput) {
            if (!isPhoneNumber(loginId)) {
                return false;
            }
            const [phoneAreaCodeTmp, phoneTmp] = splitPhone(loginId);
            return !checkPhoneRule(phoneAreaCodeTmp, phoneTmp);
        }
        return isEmail(loginId.trim());
    }, [isPhoneInput, loginId]);

    const buttonDisabled = !loginId || !isLoginIdValid() || !verificationCode || isLoading;

    // 昵称输入对话框
    const nicknameModal = (
        <CustomInputModal
            visible={showNicknameModal}
            title={options.title}
            placeholder={options.placeholder}
            confirmContent={options.confirmContent}
            showCancelButton={options.showCancelButton}
            cancelContent={options.cancelContent}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
        />
    );

    const proceedButton = (
        <View style={styles.loginButtonContainer}>
            <Button
                disabled={buttonDisabled}
                onPress={preSignIn}
                size='lg'
                testID={buttonDisabled ? 'login_form.signin.button.disabled' : 'login_form.signin.button'}
                text={intl.formatMessage(isLoading ? messages.signingIn : messages.signIn)}
                showLoader={isLoading}
                theme={theme}
            />
        </View>
    );

    return (
        <View style={styles.container}>
            {/* 手机号输入 */}
            <View style={styles.phoneInputContainer}>
                <PhoneInput
                    defaultValue={loginId}
                    onChangeText={onLoginIdChange}
                    onInputTypeChange={onInputTypeChange}
                    theme={theme}
                />
            </View>

            {/* 验证码输入和获取验证码按钮 */}
            <View style={styles.verifyAccountCodeContainer}>
                <View style={styles.verifyAccountCodeInput}>
                    <FloatingTextInput
                        rawInput={true}
                        blurOnSubmit={false}
                        autoComplete='one-time-code'
                        disableFullscreenUI={true}
                        enablesReturnKeyAutomatically={true}
                        error={error ? ' ' : ''}
                        keyboardType='number-pad'
                        label={intl.formatMessage(messages.verificationCode)}
                        onChangeText={onCodeChange}
                        onSubmitEditing={onCodeInputSubmitting}
                        ref={codeRef}
                        returnKeyType='join'
                        hideErrorIcon={true}
                        testID='login_form.verification.code.input'
                        theme={theme}
                        value={verificationCode}
                        editable={countdown > 0}
                    />
                </View>
                <TouchableOpacity
                    style={[
                        styles.getCodeButton,
                        (!loginId || !isLoginIdValid() || countdown > 0 || isGettingCode) && styles.getCodeButtonDisabled,
                    ]}
                    onPress={preGetCode}
                    disabled={!loginId || !isLoginIdValid() || countdown > 0 || isGettingCode}
                    hitSlop={hitSlop}
                    testID='login_form.get.code.button'
                >
                    <Text
                        style={[
                            styles.getCodeButtonText,
                            (!loginId || !isLoginIdValid() || countdown > 0 || isGettingCode) && styles.getCodeButtonTextDisabled,
                        ]}
                    >
                        {getCodeButtonText()}
                    </Text>
                </TouchableOpacity>
            </View>

            {/* 错误信息 */}
            {error && (
                <Text style={styles.errorText}>
                    {error}
                </Text>
            )}

            {/* 登录按钮 */}
            {proceedButton}

            {/* 昵称输入对话框 */}
            {nicknameModal}
        </View>
    );
};

export default PhoneLoginForm;
