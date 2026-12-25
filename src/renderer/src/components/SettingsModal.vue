<template>
    <div id="settingsModal" class="modal-overlay" :class="{ active: uiStore.settingsModalVisible }">
        <div class="modal-content settings-modal-content ui-modal-shell">
            <div class="modal-header">
                <span data-i18n="settingsTitle">{{ $t('settingsTitle') }}</span>
                <button type="button" class="ui-modal-close" :aria-label="$t('btnClose')" @click="uiStore.closeSettings()">✕</button>
            </div>

            <div class="tab-header settings-tab-header">
                <div class="tab-btn settings-tab" :class="{ active: settingsStore.activeTab === 'extensions' }"
                    @click="settingsStore.setTab('extensions')" data-i18n="settingsTabExtensions">
                    {{ $t('settingsTabExtensions') }}
                </div>
                <div class="tab-btn settings-tab" :class="{ active: settingsStore.activeTab === 'advanced' }"
                    @click="settingsStore.setTab('advanced')" data-i18n="settingsTabAdvanced">
                    {{ $t('settingsTabAdvanced') }}
                </div>
                <div class="tab-btn settings-tab" :class="{ active: settingsStore.activeTab === 'cloud-sync' }"
                    @click="settingsStore.setTab('cloud-sync')" data-i18n="settingsTabCloudSync">
                    {{ $t('settingsTabCloudSync') }}
                </div>
                <div class="tab-btn settings-tab" :class="{ active: settingsStore.activeTab === 'default-bookmarks' }"
                    @click="settingsStore.setTab('default-bookmarks')" data-i18n="settingsTabDefaultBookmarks">
                    {{ $t('settingsTabDefaultBookmarks') }}
                </div>
                <div class="tab-btn settings-tab" :class="{ active: settingsStore.activeTab === 'default-passwords' }"
                    @click="settingsStore.setTab('default-passwords')" data-i18n="settingsTabDefaultPasswords">
                    {{ $t('settingsTabDefaultPasswords') }}
                </div>
            </div>

            <div id="settingsContent" class="settings-content">
                <div v-if="settingsStore.activeTab === 'extensions'" class="settings-section">
                    <h3 class="settings-section-title" data-i18n="settingsExtTitle">{{ $t('settingsExtTitle') }}</h3>
                    <p class="settings-section-desc" data-i18n="settingsExtDesc">
                        {{ $t('settingsExtDesc') }}
                    </p>
                    <div class="ext-install-toolbar">
                        <button class="outline ext-toolbar-btn" @click="showStoreSearch = !showStoreSearch" :disabled="installingExtension">{{ $t('settingsUxSearchStore') }}</button>
                        <button class="outline ext-toolbar-btn" @click="handleSelectCrx" :disabled="installingExtension">{{ $t('settingsUxInstallCrx') }}</button>
                        <button class="ext-toolbar-btn" @click="handleSelectExtension" :disabled="installingExtension" data-i18n="settingsExtAddBtn">
                            {{ $t('settingsExtAddBtn') }}
                        </button>
                    </div>

                    <div v-if="installingExtension" class="ext-install-progress">
                        <div class="ext-install-progress-head">
                            <span>{{ installProgressMessage || $t('settingsUxInstallingDefault') }}</span>
                            <span>{{ installProgressPercent }}%</span>
                        </div>
                        <div class="ext-install-progress-track">
                            <div class="ext-install-progress-fill" :style="{ width: installProgressPercent + '%' }"></div>
                        </div>
                    </div>

                    <div v-if="showStoreSearch" class="ext-store-search-panel">
                        <div class="ext-search-row">
                            <input v-model="storeSearchQuery" type="text" class="ext-search-input" :placeholder="$t('settingsUxSearchPlaceholder')">
                            <button class="outline ext-search-btn" @click="handleSearchStore" :disabled="storeSearching || installingExtension">
                                {{ storeSearching ? $t('settingsUxSearching') : $t('settingsUxSearch') }}
                            </button>
                        </div>
                        <div v-if="storeSearchResults.length === 0" class="ext-search-empty">
                            {{ $t('settingsUxNoSearchResults') }}
                        </div>
                        <div v-else class="ext-search-results">
                            <div v-for="item in storeSearchResults" :key="item.id" class="ext-item ext-search-item">
                                <div class="ext-search-info">
                                    <div class="ext-search-name">{{ item.name }}</div>
                                    <div class="ext-search-id">{{ item.id }}</div>
                                    <div class="ext-search-desc">{{ item.description }}</div>
                                </div>
                                <button class="primary outline ext-install-btn" @click="handleInstallStore(item)" :disabled="installingExtension || installingStoreId === item.id">
                                    {{ installingStoreId === item.id ? $t('settingsUxInstalling') : $t('settingsUxInstall') }}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div id="userExtensionList" class="ext-user-list">
                        <div v-if="settingsStore.userExtensions.length === 0"
                            class="ext-empty" data-i18n="settingsExtNoExt">
                            {{ $t('settingsExtNoExt') }}
                        </div>
                        <div v-else v-for="ext in settingsStore.userExtensions" :key="ext.id || ext.path" class="ext-item ext-user-item">
                            <div class="ext-main">
                                <div class="ext-name">{{ ext.name || ext.path.split(/[\\/]/).pop() }}</div>
                                <div class="ext-path">{{ ext.path }}</div>
                                <div class="ext-meta">
                                    {{ formatExtensionSource(ext.source) }}<span v-if="ext.version"> · v{{ ext.version }}</span>
                                </div>

                                <div class="ext-scope-row">
                                    <label class="ext-scope-label">{{ $t('settingsUxApplyScope') }}</label>
                                    <select :value="ext.applyMode || 'all'" class="ext-scope-select"
                                        @change="(e) => handleExtensionScopeChange(ext, e.target.value)">
                                        <option value="all">{{ $t('settingsUxScopeAll') }}</option>
                                        <option value="selected">{{ $t('settingsUxScopeSelected') }}</option>
                                    </select>
                                </div>

                                <div v-if="(ext.applyMode || 'all') === 'selected'" class="scope-panel">
                                    <div class="scope-layout">
                                        <div class="scope-group-list">
                                            <button
                                                v-for="group in getScopeGroups(ext)"
                                                :key="group.key"
                                                class="outline scope-group-btn"
                                                :class="{ active: getActiveScopeGroupKey(ext) === group.key }"
                                                @click="setActiveScopeGroup(ext, group.key)">
                                                <span class="scope-group-label">{{ group.label }}</span>
                                                <span class="scope-group-count">{{ group.profiles.length }}</span>
                                            </button>
                                        </div>
                                        <div class="scope-profile-pane">
                                            <div class="scope-profile-header">
                                                <span class="scope-group-name">{{ getActiveScopeGroupLabel(ext) }}</span>
                                                <button class="outline scope-group-select-btn" @click="toggleSelectGroup(ext, getActiveScopeGroup(ext))">
                                                    {{ isGroupFullySelected(ext, getActiveScopeGroup(ext)) ? $t('settingsUxUnselectAllGroup') : $t('settingsUxSelectAllGroup') }}
                                                </button>
                                            </div>
                                            <div class="scope-profile-col">
                                                <button
                                                    v-for="profile in getActiveScopeProfiles(ext)"
                                                    :key="profile.id"
                                                    class="outline scope-profile-chip"
                                                    :class="{ selected: (ext.profileIds || []).includes(profile.id) }"
                                                    @click="toggleProfileCard(ext, profile.id)">
                                                    {{ profile.name }}
                                                </button>
                                                <span v-if="getActiveScopeProfiles(ext).length === 0" class="scope-empty-inline">{{ $t('settingsUxNoProfiles') }}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <button class="danger outline ext-remove-btn" @click="settingsStore.removeExtension(ext)" data-i18n="settingsExtRemove">
                                {{ $t('settingsExtRemove') }}
                            </button>
                        </div>
                    </div>
                </div>

                <div v-if="settingsStore.activeTab === 'cloud-sync'" class="settings-section">
                    <WebDavSettings />
                </div>
                <div v-if="settingsStore.activeTab === 'default-bookmarks'" class="settings-section">
                    <h3 class="settings-section-title">{{ $t('defaultBookmarkTitle') }}</h3>
                    <p class="default-bookmark-desc">{{ $t('defaultBookmarkDesc') }}</p>

                    <div class="default-bookmark-list">
                        <div v-if="settingsStore.defaultBookmarks.length === 0" class="default-bookmark-empty">
                            {{ $t('defaultBookmarkEmpty') }}
                        </div>
                        <div v-for="(bookmark, index) in settingsStore.defaultBookmarks" :key="bookmark.id || index" class="default-bookmark-item">
                            <div class="default-bookmark-fields">
                                <input v-model="bookmark.name" type="text" :placeholder="$t('defaultBookmarkNamePlaceholder')" maxlength="200">
                                <input v-model="bookmark.url" type="url" :placeholder="$t('settingsUxUrlPlaceholder')" spellcheck="false">
                            </div>
                            <button class="danger outline default-bookmark-remove" type="button" @click="removeDefaultBookmark(index)" :title="$t('defaultBookmarkRemove')">×</button>
                        </div>
                    </div>

                    <button class="outline default-bookmark-add" type="button" @click="addDefaultBookmark">
                        + {{ $t('defaultBookmarkAdd') }}
                    </button>

                    <div class="default-bookmark-scope">
                        <div class="default-bookmark-label">{{ $t('defaultBookmarkScopeTitle') }}</div>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultBookmarkScope.mode" type="radio" value="all">
                            <span>{{ $t('defaultBookmarkScopeAll') }}</span>
                        </label>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultBookmarkScope.mode" type="radio" value="includeTags">
                            <span>{{ $t('defaultBookmarkScopeInclude') }}</span>
                        </label>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultBookmarkScope.mode" type="radio" value="excludeTags">
                            <span>{{ $t('defaultBookmarkScopeExclude') }}</span>
                        </label>

                        <div v-if="settingsStore.defaultBookmarkScope.mode !== 'all'" class="default-bookmark-tags">
                            <div class="default-bookmark-tag-input-row">
                                <input
                                    v-model="bookmarkTagDraft"
                                    type="text"
                                    :placeholder="$t('defaultBookmarkTagPlaceholder')"
                                    @keydown.enter.prevent="addBookmarkTag">
                                <button class="outline" type="button" @click="addBookmarkTag">{{ $t('defaultBookmarkTagAdd') }}</button>
                            </div>
                            <div v-if="bookmarkTagOptions.length === 0" class="default-bookmark-empty">{{ $t('defaultBookmarkNoTags') }}</div>
                            <label v-for="tag in bookmarkTagOptions" :key="tag" class="default-bookmark-tag">
                                <input type="checkbox" :checked="settingsStore.defaultBookmarkScope.tags.includes(tag)" @change="toggleBookmarkTag(tag, $event)">
                                <span>{{ tag }}</span>
                            </label>
                        </div>
                    </div>
                </div>

                <div v-if="settingsStore.activeTab === 'default-passwords'" class="settings-section">
                    <h3 class="settings-section-title">{{ $t('defaultPasswordTitle') }}</h3>
                    <p class="default-bookmark-desc">{{ $t('defaultPasswordDesc') }}</p>

                    <div class="default-password-list">
                        <div v-if="settingsStore.defaultPasswords.length === 0" class="default-bookmark-empty">
                            {{ $t('defaultPasswordEmpty') }}
                        </div>
                        <div v-for="(entry, index) in settingsStore.defaultPasswords" :key="entry.id || index" class="default-password-item">
                            <div class="default-password-header">
                                <span>{{ $t('defaultPasswordEntry') }} {{ index + 1 }}</span>
                                <button class="danger outline default-bookmark-remove" type="button" @click="removeDefaultPassword(index)" :title="$t('defaultPasswordRemove')">×</button>
                            </div>
                            <div class="default-password-fields">
                                <input v-model="entry.name" type="text" :placeholder="$t('defaultPasswordNamePlaceholder')" maxlength="200">
                                <input v-model="entry.url" type="url" :placeholder="$t('settingsUxUrlPlaceholder')" spellcheck="false">
                                <input v-model="entry.username" type="text" :placeholder="$t('defaultPasswordUsernamePlaceholder')" autocomplete="off">
                                <input v-model="entry.password" type="password" :placeholder="$t('defaultPasswordPasswordPlaceholder')" autocomplete="new-password">
                            </div>
                            <textarea v-model="entry.notes" class="default-password-notes" :placeholder="$t('defaultPasswordNotesPlaceholder')" rows="2"></textarea>
                            <label class="default-password-two-factor">
                                <input v-model="entry.twoFactorEnabled" type="checkbox">
                                <span>{{ $t('defaultPasswordTwoFactor') }}</span>
                            </label>
                            <input v-if="entry.twoFactorEnabled" v-model="entry.twoFactorSecret" class="default-password-secret" type="password" :placeholder="$t('defaultPasswordSecretPlaceholder')" autocomplete="off" spellcheck="false">
                        </div>
                    </div>

                    <button class="outline default-bookmark-add" type="button" @click="addDefaultPassword">
                        + {{ $t('defaultPasswordAdd') }}
                    </button>

                    <div class="default-bookmark-scope">
                        <div class="default-bookmark-label">{{ $t('defaultPasswordScopeTitle') }}</div>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultPasswordScope.mode" type="radio" value="all">
                            <span>{{ $t('defaultBookmarkScopeAll') }}</span>
                        </label>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultPasswordScope.mode" type="radio" value="includeTags">
                            <span>{{ $t('defaultBookmarkScopeInclude') }}</span>
                        </label>
                        <label class="default-bookmark-radio">
                            <input v-model="settingsStore.defaultPasswordScope.mode" type="radio" value="excludeTags">
                            <span>{{ $t('defaultBookmarkScopeExclude') }}</span>
                        </label>

                        <div v-if="settingsStore.defaultPasswordScope.mode !== 'all'" class="default-bookmark-tags">
                            <div class="default-bookmark-tag-input-row">
                                <input
                                    v-model="passwordTagDraft"
                                    type="text"
                                    :placeholder="$t('defaultBookmarkTagPlaceholder')"
                                    @keydown.enter.prevent="addPasswordTag">
                                <button class="outline" type="button" @click="addPasswordTag">{{ $t('defaultBookmarkTagAdd') }}</button>
                            </div>
                            <div v-if="passwordTagOptions.length === 0" class="default-bookmark-empty">{{ $t('defaultBookmarkNoTags') }}</div>
                            <label v-for="tag in passwordTagOptions" :key="tag" class="default-bookmark-tag">
                                <input type="checkbox" :checked="settingsStore.defaultPasswordScope.tags.includes(tag)" @change="togglePasswordTag(tag, $event)">
                                <span>{{ tag }}</span>
                            </label>
                        </div>
                    </div>
                </div>

                <AdvancedSettings v-if="uiStore.settingsModalVisible && settingsStore.activeTab === 'advanced'" />
            </div>

            <div class="modal-footer settings-footer">
                <span class="settings-footer-hint">{{ settingsFooterHint }}</span>
                <div class="settings-footer-actions">
                    <button class="outline settings-footer-btn" @click="uiStore.closeSettings()" data-i18n="btnClose">{{ $t('btnClose') }}</button>
                    <button v-if="settingsStore.activeTab === 'default-bookmarks'" class="primary settings-footer-btn" @click="handleSaveDefaultBookmarks">{{ $t('defaultBookmarkSave') }}</button>
                    <button v-else-if="settingsStore.activeTab === 'default-passwords'" class="primary settings-footer-btn" @click="handleSaveDefaultPasswords">{{ $t('defaultPasswordSave') }}</button>
                    <span v-else class="settings-footer-slot"></span>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { settingService } from '../services/setting.service';
import { useProfileStore } from '../store/useProfileStore';
import AdvancedSettings from './AdvancedSettings.vue';
import WebDavSettings from './WebDavSettings.vue';

const uiStore = useUIStore();
const settingsStore = useSettingsStore();

const showStoreSearch = ref(false);
const storeSearchQuery = ref('');
const storeSearchResults = ref([]);
const storeSearching = ref(false);
const profileStore = useProfileStore();
const profileOptions = computed(() => profileStore.profiles);
const installingExtension = ref(false);
const installingStoreId = ref('');
const installProgressPercent = ref(0);
const installProgressMessage = ref('');
const scopeGroupState = ref({});
const bookmarkTagDraft = ref('');
const passwordTagDraft = ref('');

const translate = (key) => (typeof window !== 'undefined' && window.t ? window.t(key) : key);

const translateWithParams = (key, params) => {
    let text = translate(key);
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
};

const settingsFooterHint = computed(() => {
    if (settingsStore.activeTab === 'default-bookmarks') return translate('defaultBookmarkHint');
    if (settingsStore.activeTab === 'default-passwords') return translate('defaultPasswordHint');
    return '';
});

const formatExtensionSource = (source) => {
    const normalized = String(source || 'folder').trim().toLowerCase();
    const sourceKey = normalized === 'crx'
        ? 'settingsUxSourceCrx'
        : (normalized === 'store' ? 'settingsUxSourceStore' : 'settingsUxSourceFolder');
    return translateWithParams('settingsUxSource', { source: translate(sourceKey) });
};

const bookmarkTagOptions = computed(() => {
    const tags = new Set();
    for (const profile of Array.isArray(profileOptions.value) ? profileOptions.value : []) {
        for (const tag of Array.isArray(profile?.tags) ? profile.tags : []) {
            const value = String(tag || '').trim();
            if (value) tags.add(value);
        }
    }
    for (const tag of Array.isArray(settingsStore.defaultBookmarkScope?.tags) ? settingsStore.defaultBookmarkScope.tags : []) {
        const value = String(tag || '').trim();
        if (value) tags.add(value);
    }
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
});

const passwordTagOptions = computed(() => {
    const tags = new Set();
    for (const profile of Array.isArray(profileOptions.value) ? profileOptions.value : []) {
        for (const tag of Array.isArray(profile?.tags) ? profile.tags : []) {
            const value = String(tag || '').trim();
            if (value) tags.add(value);
        }
    }
    for (const tag of Array.isArray(settingsStore.defaultPasswordScope?.tags) ? settingsStore.defaultPasswordScope.tags : []) {
        const value = String(tag || '').trim();
        if (value) tags.add(value);
    }
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
});

onMounted(() => {
    settingService.onExtensionInstallProgress((payload) => {
        if (!payload) return;
        installingExtension.value = !payload.done;
        installProgressPercent.value = Number(payload.percent || 0);
        installProgressMessage.value = payload.message || '';
        if (payload.done) {
            installProgressPercent.value = 100;
        }
    });
});

watch(() => uiStore.settingsModalVisible && settingsStore.activeTab, tab => {
    if (['extensions', 'default-bookmarks', 'default-passwords'].includes(tab) && !profileStore.profilesLoaded) profileStore.loadProfiles();
});

const handleSelectExtension = async () => {
    const path = await settingService.selectExtensionFolder();
    if (path) {
        try {
            installingExtension.value = true;
            installProgressPercent.value = 0;
            installProgressMessage.value = translate('settingsUxPreparingFolderInstall');
            await settingsStore.addExtension(path);
            uiStore.showAlert(translate('settingsExtAdded'));
        } finally {
            installingExtension.value = false;
        }
    }
};

const handleSelectCrx = async () => {
    const path = await settingService.selectExtensionCrx();
    if (path) {
        try {
            installingExtension.value = true;
            installProgressPercent.value = 0;
            installProgressMessage.value = translate('settingsUxPreparingCrxInstall');
            await settingsStore.addCrxExtension(path);
            uiStore.showAlert(translate('settingsUxCrxInstalled'));
        } finally {
            installingExtension.value = false;
        }
    }
};

const handleSearchStore = async () => {
    storeSearching.value = true;
    try {
        storeSearchResults.value = await settingService.searchExtensionStore(storeSearchQuery.value);
    } catch (e) {
        storeSearchResults.value = [];
        uiStore.showAlert(translateWithParams('settingsUxStoreSearchFailed', { message: e.message }));
    } finally {
        storeSearching.value = false;
    }
};

const handleInstallStore = async (item) => {
    try {
        installingExtension.value = true;
        installingStoreId.value = item?.id || '';
        installProgressPercent.value = 0;
        installProgressMessage.value = translate('settingsUxPreparingStoreInstall');
        await settingsStore.addStoreExtension(item);
        uiStore.showAlert(translateWithParams('settingsUxStoreInstalled', { name: item.name }));
    } catch (e) {
        uiStore.showAlert(translateWithParams('settingsUxInstallFailed', { message: e.message }));
    } finally {
        installingStoreId.value = '';
        installingExtension.value = false;
    }
};

const handleExtensionScopeChange = async (ext, mode) => {
    const applyMode = mode === 'selected' ? 'selected' : 'all';
    const profileIds = applyMode === 'selected'
        ? Array.from(ext.profileIds || []).map(v => String(v || '')).filter(Boolean)
        : [];
    try {
        await settingsStore.updateExtensionScope(ext.id, applyMode, profileIds);
    } catch (e) {
        uiStore.showAlert(translateWithParams('settingsUxSaveScopeFailed', { message: e.message }));
    }
};

const createBookmarkId = () => window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const addDefaultBookmark = () => {
    settingsStore.defaultBookmarks.push({ id: createBookmarkId(), name: '', url: '' });
};

const removeDefaultBookmark = (index) => {
    settingsStore.defaultBookmarks.splice(index, 1);
};

const toggleBookmarkTag = (tag, event) => {
    const selected = new Set(settingsStore.defaultBookmarkScope.tags || []);
    if (event?.target?.checked) selected.add(tag);
    else selected.delete(tag);
    settingsStore.defaultBookmarkScope = {
        ...settingsStore.defaultBookmarkScope,
        tags: Array.from(selected)
    };
};

const addBookmarkTag = () => {
    const values = String(bookmarkTagDraft.value || '')
        .split(/[,\uFF0C]/)
        .map(tag => tag.trim())
        .filter(Boolean);
    if (values.length === 0) return;
    const selected = new Set(settingsStore.defaultBookmarkScope.tags || []);
    values.forEach(tag => selected.add(tag));
    settingsStore.defaultBookmarkScope = {
        ...settingsStore.defaultBookmarkScope,
        tags: Array.from(selected)
    };
    bookmarkTagDraft.value = '';
};

const addDefaultPassword = () => {
    settingsStore.defaultPasswords.push({
        id: createBookmarkId(),
        name: '',
        url: '',
        username: '',
        password: '',
        notes: '',
        twoFactorEnabled: false,
        twoFactorSecret: ''
    });
};

const removeDefaultPassword = (index) => {
    settingsStore.defaultPasswords.splice(index, 1);
};

const togglePasswordTag = (tag, event) => {
    const selected = new Set(settingsStore.defaultPasswordScope.tags || []);
    if (event?.target?.checked) selected.add(tag);
    else selected.delete(tag);
    settingsStore.defaultPasswordScope = {
        ...settingsStore.defaultPasswordScope,
        tags: Array.from(selected)
    };
};

const addPasswordTag = () => {
    const values = String(passwordTagDraft.value || '')
        .split(/[,\uFF0C]/)
        .map(tag => tag.trim())
        .filter(Boolean);
    if (values.length === 0) return;
    const selected = new Set(settingsStore.defaultPasswordScope.tags || []);
    values.forEach(tag => selected.add(tag));
    settingsStore.defaultPasswordScope = {
        ...settingsStore.defaultPasswordScope,
        tags: Array.from(selected)
    };
    passwordTagDraft.value = '';
};

const handleSaveDefaultPasswords = async () => {
    const passwords = [];
    for (const entry of settingsStore.defaultPasswords) {
        const urlText = String(entry?.url || '').trim();
        let url;
        try {
            url = new URL(urlText);
        } catch (error) {
            uiStore.showAlert(translate('defaultPasswordUrlInvalid'));
            return;
        }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
            uiStore.showAlert(translate('defaultPasswordUrlInvalid'));
            return;
        }
        if (!String(entry?.username || '').trim() || !String(entry?.password || '')) {
            uiStore.showAlert(translate('defaultPasswordCredentialsRequired'));
            return;
        }
        if (entry.twoFactorEnabled && !String(entry?.twoFactorSecret || '').trim()) {
            uiStore.showAlert(translate('defaultPasswordSecretRequired'));
            return;
        }
        passwords.push({
            id: String(entry.id || createBookmarkId()),
            name: String(entry.name || '').trim() || url.hostname,
            url: url.href,
            username: String(entry.username || '').trim(),
            password: String(entry.password || ''),
            notes: String(entry.notes || ''),
            twoFactorEnabled: !!entry.twoFactorEnabled,
            twoFactorSecret: entry.twoFactorEnabled ? String(entry.twoFactorSecret || '').trim() : ''
        });
    }

    try {
        await settingsStore.saveDefaultPasswords(passwords, settingsStore.defaultPasswordScope);
        uiStore.showAlert(translate('defaultPasswordSaved'));
    } catch (error) {
        uiStore.showAlert(`${translate('defaultPasswordSaveFailed')}${error.message || ''}`);
    }
};

const handleSaveDefaultBookmarks = async () => {
    const bookmarks = [];
    for (const bookmark of settingsStore.defaultBookmarks) {
        const url = String(bookmark?.url || '').trim();
        if (!url) {
            uiStore.showAlert(translate('defaultBookmarkUrlRequired'));
            return;
        }
        let parsed;
        try {
            parsed = new URL(url);
        } catch (error) {
            uiStore.showAlert(translate('defaultBookmarkUrlInvalid'));
            return;
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) {
            uiStore.showAlert(translate('defaultBookmarkUrlInvalid'));
            return;
        }
        bookmarks.push({
            id: String(bookmark.id || createBookmarkId()),
            name: String(bookmark.name || '').trim() || parsed.hostname,
            url
        });
    }

    try {
        await settingsStore.saveDefaultBookmarks(bookmarks, settingsStore.defaultBookmarkScope);
        uiStore.showAlert(translate('defaultBookmarkSaved'));
    } catch (error) {
        uiStore.showAlert(`${translate('defaultBookmarkSaveFailed')}${error.message || ''}`);
    }
};

const getScopeGroups = (ext) => {
    const allProfiles = Array.isArray(profileOptions.value) ? profileOptions.value : [];
    const groups = [{
        key: '__all__',
        label: translate('settingsUxGroupAll'),
        profiles: allProfiles
    }];
    const tagMap = new Map();
    for (const profile of allProfiles) {
        const tags = Array.isArray(profile.tags) ? profile.tags : [];
        for (const tag of tags) {
            const key = String(tag || '').trim();
            if (!key) continue;
            if (!tagMap.has(key)) tagMap.set(key, []);
            tagMap.get(key).push(profile);
        }
    }
    const sortedTags = Array.from(tagMap.keys()).sort((a, b) => a.localeCompare(b));
    for (const tag of sortedTags) {
        groups.push({ key: `tag:${tag}`, label: tag, profiles: tagMap.get(tag) || [] });
    }
    return groups;
};

const getActiveScopeGroupKey = (ext) => {
    const extId = String(ext?.id || '');
    if (!extId) return '__all__';
    const groups = getScopeGroups(ext);
    const current = scopeGroupState.value[extId];
    if (current && groups.some(g => g.key === current)) return current;
    return '__all__';
};

const setActiveScopeGroup = (ext, groupKey) => {
    const extId = String(ext?.id || '');
    if (!extId) return;
    const normalized = String(groupKey || '__all__');
    scopeGroupState.value = {
        ...scopeGroupState.value,
        [extId]: normalized
    };
};

const getActiveScopeGroup = (ext) => {
    const key = getActiveScopeGroupKey(ext);
    const groups = getScopeGroups(ext);
    return groups.find(group => group.key === key) || groups[0] || { key: '__all__', label: translate('settingsUxGroupAll'), profiles: [] };
};

const getActiveScopeProfiles = (ext) => {
    const group = getActiveScopeGroup(ext);
    return Array.isArray(group?.profiles) ? group.profiles : [];
};

const getActiveScopeGroupLabel = (ext) => {
    const group = getActiveScopeGroup(ext);
    return String(group?.label || translate('settingsUxGroupAll'));
};

const isGroupFullySelected = (ext, group) => {
    const selectedSet = new Set((ext.profileIds || []).map(v => String(v || '')));
    const currentProfiles = Array.isArray(group?.profiles) ? group.profiles : [];
    if (currentProfiles.length === 0) return false;
    return currentProfiles.every(profile => selectedSet.has(String(profile.id || '')));
};

const toggleSelectGroup = async (ext, group) => {
    const currentProfiles = Array.isArray(group?.profiles) ? group.profiles : [];
    const selectedSet = new Set((ext.profileIds || []).map(v => String(v || '')));
    const allSelected = currentProfiles.length > 0 && currentProfiles.every(profile => selectedSet.has(String(profile.id || '')));
    if (allSelected) {
        for (const profile of currentProfiles) {
            selectedSet.delete(String(profile.id || ''));
        }
    } else {
        for (const profile of currentProfiles) {
            selectedSet.add(String(profile.id || ''));
        }
    }
    const selected = Array.from(selectedSet).filter(Boolean);
    try {
        await settingsStore.updateExtensionScope(ext.id, 'selected', selected);
    } catch (e) {
        uiStore.showAlert(translateWithParams('settingsUxSaveProfileListFailed', { message: e.message }));
    }
};

const toggleProfileCard = async (ext, profileId) => {
    const pid = String(profileId || '');
    if (!pid) return;
    const selectedSet = new Set((ext.profileIds || []).map(v => String(v || '')));
    if (selectedSet.has(pid)) selectedSet.delete(pid);
    else selectedSet.add(pid);
    const selected = Array.from(selectedSet).filter(Boolean);
    try {
        await settingsStore.updateExtensionScope(ext.id, 'selected', selected);
    } catch (e) {
        uiStore.showAlert(translateWithParams('settingsUxSaveProfileListFailed', { message: e.message }));
    }
};
</script>

<style scoped>
#settingsModal .modal-content.settings-modal-content {
    width: 680px;
    max-width: calc(100vw - 32px);
}

#settingsModal .settings-tab-header {
    flex-wrap: nowrap;
    gap: 2px;
    margin-bottom: 10px;
    overflow-x: auto;
    scrollbar-width: none;
}

#settingsModal .settings-tab-header::-webkit-scrollbar {
    display: none;
}

#settingsModal .settings-tab {
    flex: 0 0 auto;
    font-size: 12px;
    padding: 9px 10px;
    white-space: nowrap;
}

.settings-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 4px 4px 2px;
}

.settings-section-title {
    margin: 0 0 10px;
    color: var(--accent);
    font-size: 14px;
    font-weight: 600;
}

.settings-section-desc {
    margin: 0 0 12px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-secondary);
}

.ext-install-progress {
    margin-bottom: 12px;
    padding: 10px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.ext-install-progress-head {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 6px;
    font-size: 12px;
}

.ext-install-progress-track {
    height: 8px;
    overflow: hidden;
    background: var(--tag-bg);
    border-radius: 6px;
}

.ext-install-progress-fill {
    height: 100%;
    background: var(--accent);
    transition: width 0.2s ease;
}

.ext-store-search-panel {
    margin-bottom: 14px;
    padding: 10px;
    background: var(--input-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
}

.ext-search-input {
    min-width: 0;
    margin: 0;
}

.ext-search-empty {
    padding: 4px 0;
    font-size: 12px;
    color: var(--text-muted);
}

.ext-search-results {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ext-item {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 10px;
    margin-bottom: 8px;
    background: var(--bg-color);
    border: 1px solid var(--border);
    border-radius: 6px;
}

.ext-search-item {
    margin-bottom: 0;
}

.ext-search-info {
    min-width: 0;
}

.ext-search-name {
    font-weight: 600;
}

.ext-search-id,
.ext-search-desc {
    font-size: 11px;
    color: var(--text-secondary);
    word-break: break-all;
}

.ext-user-list {
    margin-top: 10px;
}

.ext-empty {
    padding: 20px;
    text-align: center;
    color: var(--text-muted);
}

.ext-main {
    flex: 1;
    min-width: 0;
}

.ext-name {
    font-weight: 600;
}

.ext-path {
    font-size: 11px;
    color: var(--text-secondary);
    word-break: break-all;
}

.ext-meta {
    margin-top: 4px;
    font-size: 11px;
    color: var(--text-secondary);
}

.ext-scope-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
}

.ext-scope-label {
    font-size: 11px;
    color: var(--text-secondary);
}

.ext-scope-select {
    width: 84px;
    margin: 0;
    padding: 6px 8px;
    font-size: 12px;
}

.ext-remove-btn {
    flex-shrink: 0;
    padding: 4px 12px;
    font-size: 11px;
}

.ext-install-toolbar {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
}

.ext-toolbar-btn,
.ext-search-btn,
.ext-install-btn {
    text-transform: none;
    white-space: nowrap;
    font-family: var(--font-sans);
    font-size: clamp(12px, 1.1vw, 16px);
    line-height: 1;
    min-height: 36px;
    padding: 0 14px;
    letter-spacing: 0;
}

.ext-search-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    margin-bottom: 8px;
    align-items: center;
}

.ext-search-btn,
.ext-install-btn {
    min-width: 92px;
}

@media (max-width: 1024px) {
    .ext-toolbar-btn,
    .ext-search-btn,
    .ext-install-btn {
        font-size: 12px;
        min-height: 34px;
        padding: 0 10px;
    }

    .ext-search-btn,
    .ext-install-btn {
        min-width: 78px;
    }
}

.scope-panel {
    margin-top: 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px;
    background: var(--canvas);
}

.scope-layout {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr);
    gap: 10px;
}

.scope-group-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--input-bg);
}

.scope-group-btn {
    text-transform: none;
    min-height: 28px;
    padding: 0 8px;
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

.scope-group-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
}

.scope-group-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.scope-group-count {
    font-size: 10px;
    opacity: 0.75;
    line-height: 1;
}

.scope-profile-pane {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px;
    background: var(--input-bg);
}

.scope-profile-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
}

.scope-group-name {
    font-size: 12px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--text-primary);
    white-space: nowrap;
}

.scope-group-select-btn {
    text-transform: none;
    min-height: 24px;
    padding: 0 6px;
    font-size: 11px;
    line-height: 1;
    flex-shrink: 0;
}

.scope-profile-col {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
    min-height: 28px;
}

.scope-profile-chip {
    text-transform: none;
    min-height: 0;
    height: 22px;
    padding: 0 5px;
    font-size: 12px;
    line-height: 1;
    width: auto;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.5;
}

.scope-profile-chip.selected {
    background: var(--accent-soft);
    border-color: var(--accent);
    opacity: 1;
}

.scope-empty-inline {
    font-size: 12px;
    opacity: 0.65;
    line-height: 1;
}

.default-bookmark-desc {
    font-size: 12px;
    opacity: 0.7;
    line-height: 1.5;
}

.default-bookmark-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.default-bookmark-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--canvas);
}

.default-bookmark-fields {
    display: grid;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    gap: 8px;
    flex: 1;
    min-width: 0;
}

.default-bookmark-fields input {
    min-width: 0;
    margin: 0;
}

.default-bookmark-remove {
    width: 30px;
    min-width: 30px;
    height: 30px;
    padding: 0;
    font-size: 18px;
    line-height: 1;
}

.default-bookmark-add {
    margin-top: 10px;
    font-size: 12px;
}

.default-password-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.default-password-item {
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--canvas);
}

.default-password-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 12px;
    font-weight: 600;
}

.default-password-fields {
    display: grid;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    gap: 8px;
}

.default-password-fields input,
.default-password-notes,
.default-password-secret {
    min-width: 0;
    margin: 0;
}

.default-password-notes {
    display: block;
    margin-top: 8px;
    resize: vertical;
}

.default-password-two-factor {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    font-size: 12px;
    cursor: pointer;
}

.default-password-two-factor input {
    width: auto;
    margin: 0;
}

.default-password-secret {
    display: block;
    margin-top: 8px;
}

.default-bookmark-scope {
    margin-top: 18px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--canvas);
}

.default-bookmark-label {
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 8px;
}

.default-bookmark-radio {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0 14px 6px 0;
    font-size: 12px;
    cursor: pointer;
}

.default-bookmark-radio input,
.default-bookmark-tag input {
    width: auto;
    margin: 0;
}

.default-bookmark-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 6px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
}

.default-bookmark-tag-input-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    width: 100%;
}

.default-bookmark-tag-input-row input {
    min-width: 0;
    margin: 0;
}

.default-bookmark-tag-input-row button {
    margin: 0;
    white-space: nowrap;
    font-size: 12px;
}

.default-bookmark-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    cursor: pointer;
}

.default-bookmark-empty {
    padding: 14px;
    text-align: center;
    font-size: 12px;
    opacity: 0.6;
    border: 1px dashed var(--border);
    border-radius: 6px;
}

.settings-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 46px;
    margin-top: 12px;
    padding-top: 12px;
    text-align: left;
}

.settings-footer-hint {
    min-width: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.settings-footer-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(92px, auto));
    gap: 8px;
    align-items: center;
    flex-shrink: 0;
}

.settings-footer-btn {
    min-width: 92px;
    white-space: nowrap;
}

.settings-footer-slot {
    display: block;
    min-width: 92px;
    height: 30px;
}

@media (max-width: 540px) {
    .default-bookmark-fields {
        grid-template-columns: 1fr;
    }

    .default-password-fields {
        grid-template-columns: 1fr;
    }

    .settings-footer {
        flex-wrap: wrap;
    }
}
</style>
