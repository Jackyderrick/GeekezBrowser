<script>
export function normalizeSelectQuery(value) {
    return String(value === null || value === undefined ? '' : value).trim().toLowerCase();
}

export function resolveSelectOptionLabel(option, translate) {
    if (!option) return '';
    if (option.labelKey) {
        const localizedLabel = typeof translate === 'function' ? translate(option.labelKey) : '';
        if (localizedLabel && localizedLabel !== option.labelKey) return String(localizedLabel);
    }
    if (option.label !== null && option.label !== undefined) return String(option.label);
    return String(option.value === null || option.value === undefined ? '' : option.value);
}

export function filterSelectOptions(options, query, translate) {
    const optionList = Array.isArray(options) ? options : [];
    const keyword = normalizeSelectQuery(query);
    if (!keyword) return optionList.slice();
    return optionList.filter((option) => {
        if (!option) return false;
        const searchableFields = [
            option.value,
            option.label,
            option.labelKey,
            option.subtitle,
            option.group,
            option.keywords,
            resolveSelectOptionLabel(option, translate)
        ];
        return searchableFields.some((field) => normalizeSelectQuery(field).includes(keyword));
    });
}

export function moveSelectHighlight(currentIndex, delta, itemCount) {
    const totalCount = Math.max(0, Number(itemCount) || 0);
    if (totalCount === 0) return -1;
    const step = Number(delta) >= 0 ? 1 : -1;
    const hasValidIndex = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < totalCount;
    if (!hasValidIndex) return step > 0 ? 0 : totalCount - 1;
    return (currentIndex + step + totalCount) % totalCount;
}

export function resolveSelectHighlightOnOpen(selectedIndex, itemCount) {
    const totalCount = Math.max(0, Number(itemCount) || 0);
    if (totalCount === 0) return -1;
    if (Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex < totalCount) return selectedIndex;
    return 0;
}

export function resolveSelectKeyAction(state, key) {
    const optionCount = Math.max(0, Number(state && state.optionCount) || 0);
    const isOpen = Boolean(state && state.open);
    const highlightedIndex = Number.isInteger(state && state.highlightedIndex) ? state.highlightedIndex : -1;
    const selectedIndex = Number.isInteger(state && state.selectedIndex) ? state.selectedIndex : -1;
    if (key === 'ArrowDown') {
        if (!isOpen) {
            return {
                handled: true,
                open: optionCount > 0,
                highlightedIndex: resolveSelectHighlightOnOpen(selectedIndex, optionCount),
                commitIndex: -1
            };
        }
        return {
            handled: true,
            open: true,
            highlightedIndex: moveSelectHighlight(highlightedIndex, 1, optionCount),
            commitIndex: -1
        };
    }
    if (key === 'ArrowUp') {
        if (!isOpen) {
            return {
                handled: true,
                open: optionCount > 0,
                highlightedIndex: optionCount > 0 ? optionCount - 1 : -1,
                commitIndex: -1
            };
        }
        return {
            handled: true,
            open: true,
            highlightedIndex: moveSelectHighlight(highlightedIndex, -1, optionCount),
            commitIndex: -1
        };
    }
    if (key === 'Enter') {
        if (!isOpen) {
            return {
                handled: true,
                open: optionCount > 0,
                highlightedIndex: resolveSelectHighlightOnOpen(selectedIndex, optionCount),
                commitIndex: -1
            };
        }
        const commitIndex = highlightedIndex >= 0 && highlightedIndex < optionCount ? highlightedIndex : -1;
        return {
            handled: true,
            open: commitIndex >= 0 ? false : true,
            highlightedIndex,
            commitIndex
        };
    }
    if (key === 'Escape') {
        if (!isOpen) {
            return {
                handled: false,
                open: false,
                highlightedIndex: -1,
                commitIndex: -1
            };
        }
        return {
            handled: true,
            open: false,
            highlightedIndex: -1,
            commitIndex: -1
        };
    }
    return {
        handled: false,
        open: isOpen,
        highlightedIndex,
        commitIndex: -1
    };
}
</script>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

const props = defineProps({
    modelValue: {
        type: [String, Number],
        default: ''
    },
    options: {
        type: Array,
        default: () => []
    },
    placeholder: {
        type: String,
        default: ''
    },
    searchPlaceholder: {
        type: String,
        default: ''
    },
    noResultsText: {
        type: String,
        default: ''
    },
    disabled: {
        type: Boolean,
        default: false
    },
    inputId: {
        type: String,
        default: ''
    }
});

const emit = defineEmits(['update:modelValue', 'change']);

const rootRef = ref(null);
const inputRef = ref(null);
const dropdownRef = ref(null);
const open = ref(false);
const query = ref('');
const highlightedIndex = ref(-1);

const translate = (key) => (typeof window !== 'undefined' && window.t ? window.t(key) : key);

const optionList = computed(() => (Array.isArray(props.options) ? props.options.filter(Boolean) : []));

const filteredOptions = computed(() => filterSelectOptions(optionList.value, query.value, translate));

const selectedOptionIndex = computed(() => {
    const targetValue = String(props.modelValue === null || props.modelValue === undefined ? '' : props.modelValue);
    return optionList.value.findIndex((option) => String(option.value) === targetValue);
});

const selectedOption = computed(() => (selectedOptionIndex.value >= 0 ? optionList.value[selectedOptionIndex.value] : null));

const selectedLabel = computed(() => {
    if (selectedOption.value) return resolveSelectOptionLabel(selectedOption.value, translate);
    return String(props.modelValue === null || props.modelValue === undefined ? '' : props.modelValue);
});

const inputText = computed(() => (open.value ? query.value : selectedLabel.value));

const resolvedPlaceholder = computed(() => props.placeholder || translate('formUxSelectPlaceholder'));

const resolvedSearchPlaceholder = computed(() => props.searchPlaceholder || translate('formUxSearchPlaceholder'));

const resolvedNoResultsText = computed(() => props.noResultsText || translate('formUxNoResults'));

watch(highlightedIndex, async (index) => {
    if (index < 0 || !open.value) return;
    await nextTick();
    const activeOption = dropdownRef.value
        ? dropdownRef.value.querySelector(`[data-option-index="${index}"]`)
        : null;
    if (activeOption && typeof activeOption.scrollIntoView === 'function') {
        activeOption.scrollIntoView({ block: 'nearest' });
    }
});

function optionLabel(option) {
    return resolveSelectOptionLabel(option, translate);
}

function showGroupHeader(index) {
    const currentOption = filteredOptions.value[index];
    if (!currentOption || !currentOption.group) return false;
    if (index === 0) return true;
    const previousOption = filteredOptions.value[index - 1];
    return !previousOption || previousOption.group !== currentOption.group;
}

function resetHighlightToSelected() {
    highlightedIndex.value = resolveSelectHighlightOnOpen(selectedOptionIndex.value, filteredOptions.value.length);
}

function openDropdown() {
    if (props.disabled) return;
    open.value = true;
    query.value = '';
    highlightedIndex.value = resolveSelectHighlightOnOpen(selectedOptionIndex.value, filteredOptions.value.length);
}

function closeDropdown() {
    open.value = false;
    query.value = '';
    highlightedIndex.value = -1;
}

function chooseOption(option) {
    if (!option) return;
    emit('update:modelValue', option.value);
    emit('change', option.value, option);
    open.value = false;
    query.value = '';
    highlightedIndex.value = -1;
}

function handleInput(event) {
    if (props.disabled) return;
    open.value = true;
    query.value = event.target.value;
    highlightedIndex.value = filteredOptions.value.length > 0 ? 0 : -1;
}

function handleKeydown(event) {
    if (props.disabled) return;
    if (event.key === 'Tab') {
        closeDropdown();
        return;
    }
    const action = resolveSelectKeyAction({
        open: open.value,
        highlightedIndex: highlightedIndex.value,
        optionCount: filteredOptions.value.length,
        selectedIndex: selectedOptionIndex.value
    }, event.key);
    if (!action.handled) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
        closeDropdown();
        return;
    }
    open.value = action.open;
    highlightedIndex.value = action.highlightedIndex;
    if (action.commitIndex >= 0) {
        chooseOption(filteredOptions.value[action.commitIndex]);
    }
}

function handleDocumentMouseDown(event) {
    if (!open.value) return;
    if (rootRef.value && rootRef.value.contains(event.target)) return;
    closeDropdown();
}

onMounted(() => {
    document.addEventListener('mousedown', handleDocumentMouseDown);
});

onUnmounted(() => {
    document.removeEventListener('mousedown', handleDocumentMouseDown);
});

defineExpose({
    openDropdown,
    closeDropdown,
    selectOption: chooseOption,
    resetHighlightToSelected
});
</script>

<template>
    <div
        ref="rootRef"
        class="searchable-select"
        :class="{ open: open, disabled: disabled }"
        data-searchable-select="true"
    >
        <div class="select-control">
            <input
                ref="inputRef"
                :id="inputId || undefined"
                class="select-input"
                type="text"
                :value="inputText"
                :placeholder="open ? resolvedSearchPlaceholder : resolvedPlaceholder"
                :disabled="disabled"
                autocomplete="off"
                spellcheck="false"
                role="combobox"
                aria-autocomplete="list"
                :aria-expanded="open"
                @focus="openDropdown"
                @input="handleInput"
                @keydown="handleKeydown"
            >
            <span class="select-caret" :class="{ expanded: open }" aria-hidden="true">▾</span>
        </div>
        <div v-if="open" ref="dropdownRef" class="select-dropdown" role="listbox">
            <div v-if="!filteredOptions.length" class="select-empty">{{ resolvedNoResultsText }}</div>
            <template v-for="(option, index) in filteredOptions" :key="String(option.value)">
                <div v-if="showGroupHeader(index)" class="select-group-label">{{ option.group }}</div>
                <div
                    class="select-option"
                    :class="{ highlighted: index === highlightedIndex, selected: String(option.value) === String(modelValue) }"
                    :data-option-index="index"
                    role="option"
                    :aria-selected="String(option.value) === String(modelValue)"
                    @mousedown.prevent="chooseOption(option)"
                    @mouseenter="highlightedIndex = index"
                >
                    <span class="select-option-label">{{ optionLabel(option) }}</span>
                    <span v-if="option.subtitle" class="select-option-subtitle">{{ option.subtitle }}</span>
                </div>
            </template>
        </div>
    </div>
</template>

<style scoped>
.searchable-select {
    position: relative;
    width: 100%;
}

.select-control {
    position: relative;
    display: flex;
    align-items: center;
}

.select-input {
    width: 100%;
    margin: 0;
    padding-right: 26px;
}

.select-caret {
    position: absolute;
    right: 9px;
    color: var(--text-muted);
    font-size: 11px;
    pointer-events: none;
    transition: transform 0.16s ease;
}

.select-caret.expanded {
    transform: rotate(180deg);
}

.select-dropdown {
    position: absolute;
    z-index: 60;
    top: calc(100% + 3px);
    left: 0;
    right: 0;
    max-height: 220px;
    overflow-y: auto;
    padding: 4px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-pop);
}

.select-empty {
    padding: 8px 10px;
    font-size: 11px;
    color: var(--text-muted);
}

.select-group-label {
    padding: 5px 8px 3px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text-muted);
    text-transform: uppercase;
}

.select-option {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 11.5px;
    color: var(--text-primary);
    cursor: pointer;
}

.select-option.highlighted {
    background: var(--accent-soft);
    color: var(--accent);
}

.select-option.selected {
    font-weight: 600;
}

.select-option-subtitle {
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.select-option.highlighted .select-option-subtitle {
    color: var(--text-secondary);
}

.searchable-select.disabled {
    opacity: 0.55;
    pointer-events: none;
}
</style>
