(function () {
    'use strict';

    const MESSAGE_TYPE = 'GEEKEZ_HUMAN_TYPING_START';
    const MAX_TEXT_LENGTH = 10000;
    const INPUT_TYPES = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number']);
    const PAUSE_CHARACTER = /[\s.,!?;:'"()[\]{}<>/\\|@#$%^&*\-_+=~`，。！？；：、（）【】《》“”‘’]/;
    const SPEED_CONFIG = {
        fast: { min: 25, max: 65, pauseMin: 0, pauseMax: 0 },
        normal: { min: 50, max: 125, pauseMin: 40, pauseMax: 110 },
        slow: { min: 90, max: 190, pauseMin: 0, pauseMax: 0 }
    };
    let activeSession = null;
    let toastElement = null;
    let toastTimer = null;

    function normalizeSpeed(speed) {
        return Object.prototype.hasOwnProperty.call(SPEED_CONFIG, speed) ? speed : 'normal';
    }

    function randomInteger(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    function isPauseCharacter(character) {
        return PAUSE_CHARACTER.test(character);
    }

    function computeCharacterDelay(character, speed) {
        const config = SPEED_CONFIG[normalizeSpeed(speed)];
        let delay = randomInteger(config.min, config.max);
        if (normalizeSpeed(speed) === 'normal' && isPauseCharacter(character)) {
            delay += randomInteger(config.pauseMin, config.pauseMax);
        }
        return delay;
    }

    function splitGraphemes(text) {
        if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
            const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
            return Array.from(segmenter.segment(text), item => item.segment);
        }
        return Array.from(text);
    }

    function limitCharacters(text) {
        const characters = splitGraphemes(text);
        return {
            characters: characters.slice(0, MAX_TEXT_LENGTH),
            truncated: characters.length > MAX_TEXT_LENGTH
        };
    }

    function isTextControl(element) {
        return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
    }

    function isSingleLineInput(element) {
        return element instanceof HTMLInputElement;
    }

    function normalizeTextForTarget(text, target) {
        const normalized = String(text).replace(/\r\n?/g, '\n');
        if (isSingleLineInput(target)) return normalized.replace(/\n/g, ' ');
        return normalized;
    }

    function resolveEditableElement(element) {
        if (!element || element.nodeType !== 1) return null;
        if (element instanceof HTMLInputElement) {
            if (element.disabled || element.readOnly) return null;
            const type = (element.type || 'text').toLowerCase();
            return INPUT_TYPES.has(type) ? element : null;
        }
        if (element instanceof HTMLTextAreaElement) {
            return element.disabled || element.readOnly ? null : element;
        }
        if (element.isContentEditable) {
            const root = element.closest ? element.closest('[contenteditable]') : null;
            if (root && root.isContentEditable) return root;
            return element;
        }
        const editable = element.closest ? element.closest('[contenteditable]') : null;
        return editable && editable.isContentEditable ? editable : null;
    }

    function deepActiveElement() {
        let element = document.activeElement;
        while (element && element.shadowRoot && element.shadowRoot.activeElement) {
            element = element.shadowRoot.activeElement;
        }
        return element;
    }

    function findEditableTarget() {
        const active = resolveEditableElement(deepActiveElement());
        if (active) return active;
        const selection = window.getSelection ? window.getSelection() : null;
        const anchor = selection && selection.anchorNode ? selection.anchorNode : null;
        if (!anchor) return null;
        const anchorElement = anchor.nodeType === 1 ? anchor : anchor.parentElement;
        return resolveEditableElement(anchorElement);
    }

    function captureSelectionState(activeElement) {
        const selection = window.getSelection ? window.getSelection() : null;
        const ranges = [];
        if (selection) {
            for (let index = 0; index < selection.rangeCount; index += 1) {
                ranges.push(selection.getRangeAt(index).cloneRange());
            }
        }
        let start = null;
        let end = null;
        if (activeElement && isTextControl(activeElement)) {
            try {
                start = activeElement.selectionStart;
                end = activeElement.selectionEnd;
            } catch {}
        }
        return { ranges, start, end };
    }

    function restoreSelectionState(activeElement, state) {
        if (activeElement && typeof activeElement.focus === 'function') {
            try { activeElement.focus({ preventScroll: true }); } catch {}
        }
        if (activeElement && isTextControl(activeElement) && typeof state.start === 'number' && typeof state.end === 'number') {
            try { activeElement.setSelectionRange(state.start, state.end); } catch {}
            return;
        }
        const selection = window.getSelection ? window.getSelection() : null;
        if (!selection || !state.ranges.length) return;
        selection.removeAllRanges();
        for (const range of state.ranges) selection.addRange(range);
    }

    function readClipboardWithPasteFallback(originalError) {
        return new Promise(resolve => {
            const previousActive = deepActiveElement();
            const previousSelection = captureSelectionState(previousActive);
            let container = null;
            let result = { text: '', error: originalError };
            try {
                container = document.createElement('textarea');
                container.value = '';
                container.setAttribute('aria-hidden', 'true');
                container.style.position = 'fixed';
                container.style.left = '-9999px';
                container.style.top = '0';
                container.style.opacity = '0';
                (document.body || document.documentElement).appendChild(container);
                container.focus({ preventScroll: true });
                const executed = typeof document.execCommand === 'function' && document.execCommand('paste');
                if (executed) result = { text: container.value || '', error: null };
            } catch (error) {
                result = { text: '', error: error || originalError };
            } finally {
                if (container && container.parentNode) container.parentNode.removeChild(container);
                restoreSelectionState(previousActive, previousSelection);
            }
            resolve(result);
        });
    }

    async function readClipboardText() {
        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            try {
                const text = await navigator.clipboard.readText();
                if (typeof text === 'string') return { text, error: null };
            } catch (error) {
                return readClipboardWithPasteFallback(error);
            }
        }
        return readClipboardWithPasteFallback(new Error('clipboard api unavailable'));
    }

    function showToast(message) {
        const parent = document.body || document.documentElement;
        if (!parent) return;
        if (toastTimer !== null) {
            clearTimeout(toastTimer);
            toastTimer = null;
        }
        if (toastElement && toastElement.parentNode) toastElement.parentNode.removeChild(toastElement);
        const element = document.createElement('div');
        element.textContent = message;
        element.setAttribute('role', 'status');
        element.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;border-radius:8px;background:rgba(17,24,39,.92);color:#fff;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.24);pointer-events:none;max-width:80vw;text-align:center;';
        parent.appendChild(element);
        toastElement = element;
        toastTimer = setTimeout(() => {
            if (toastElement === element && element.parentNode) element.parentNode.removeChild(element);
            if (toastElement === element) toastElement = null;
            toastTimer = null;
        }, 2600);
    }

    function delay(ms, session) {
        return new Promise(resolve => {
            if (session.cancelled) {
                resolve();
                return;
            }
            const finish = () => {
                if (session.timerId !== null) {
                    clearTimeout(session.timerId);
                    session.timerId = null;
                }
                session.wake = null;
                resolve();
            };
            session.wake = finish;
            session.timerId = setTimeout(finish, ms);
        });
    }

    function cancelSession(session) {
        if (!session || session.cancelled) return;
        session.cancelled = true;
        if (session.timerId !== null) {
            clearTimeout(session.timerId);
            session.timerId = null;
        }
        const wake = session.wake;
        session.wake = null;
        if (wake) wake();
    }

    function createEscapeHandler(session) {
        return event => {
            if (event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27) {
                event.preventDefault();
                event.stopPropagation();
                cancelSession(session);
            }
        };
    }

    function focusTarget(target) {
        const active = document.activeElement;
        if (!active || (active !== target && !(target.contains && target.contains(active)))) {
            try { target.focus({ preventScroll: true }); } catch {}
        }
        if (!isTextControl(target)) ensureContentEditableSelection(target);
    }

    function ensureContentEditableSelection(target) {
        const selection = window.getSelection ? window.getSelection() : null;
        if (!selection) return;
        const anchor = selection.anchorNode;
        if (anchor && (anchor === target || (target.contains && target.contains(anchor)))) return;
        const range = document.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
    }

    function shiftedCharacter(character) {
        if (!character || character.length !== 1) return false;
        if (character >= 'A' && character <= 'Z') return true;
        return '~!@#$%^&*()_+{}|:"<>?'.includes(character);
    }

    function buildKeyboardInit(character) {
        const isEnter = character === '\n';
        let code = '';
        if (isEnter) code = 'Enter';
        else if (character === ' ') code = 'Space';
        else if (/^[a-zA-Z]$/.test(character)) code = 'Key' + character.toUpperCase();
        else if (/^[0-9]$/.test(character)) code = 'Digit' + character;
        const keyCode = isEnter ? 13 : (character.length === 1 ? character.toUpperCase().charCodeAt(0) : 0);
        const charCode = isEnter ? 13 : (character.length === 1 ? character.charCodeAt(0) : 0);
        return {
            key: isEnter ? 'Enter' : character,
            code,
            keyCode,
            which: keyCode,
            charCode,
            shiftKey: shiftedCharacter(character),
            bubbles: true,
            cancelable: true,
            composed: true
        };
    }

    function dispatchKeyboardEvent(target, type, character) {
        const init = buildKeyboardInit(character);
        const event = new KeyboardEvent(type, init);
        if (event.keyCode !== init.keyCode) {
            try { Object.defineProperty(event, 'keyCode', { get: () => init.keyCode }); } catch {}
        }
        if (event.which !== init.which) {
            try { Object.defineProperty(event, 'which', { get: () => init.which }); } catch {}
        }
        return target.dispatchEvent(event);
    }

    function dispatchBeforeInput(target, character, inputType) {
        const beforeInput = new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            composed: true,
            inputType,
            data: character
        });
        return target.dispatchEvent(beforeInput);
    }

    function insertTextControlFallback(target, character) {
        if (target.maxLength >= 0) {
            const hasSelection = typeof target.selectionStart === 'number' && typeof target.selectionEnd === 'number';
            const selectedLength = hasSelection ? target.selectionEnd - target.selectionStart : 0;
            if (target.value.length - selectedLength + character.length > target.maxLength) return false;
        }
        const start = typeof target.selectionStart === 'number' ? target.selectionStart : target.value.length;
        const end = typeof target.selectionEnd === 'number' ? target.selectionEnd : start;
        const nextValue = target.value.slice(0, start) + character + target.value.slice(end);
        const prototype = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
        if (descriptor && descriptor.set) descriptor.set.call(target, nextValue);
        else target.value = nextValue;
        const caret = start + character.length;
        try { target.setSelectionRange(caret, caret); } catch {}
        target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            composed: true,
            inputType: 'insertText',
            data: character
        }));
        return true;
    }

    function insertIntoTextControl(target, character) {
        const inputType = character === '\n' ? 'insertLineBreak' : 'insertText';
        if (!dispatchBeforeInput(target, character, inputType)) return false;
        const before = target.value;
        if (typeof document.execCommand === 'function') {
            try {
                const executed = document.execCommand('insertText', false, character);
                if (executed && target.value !== before) return true;
                if (executed && character === '') return true;
            } catch {}
        }
        return insertTextControlFallback(target, character);
    }

    function insertContentEditableFallback(target, character, inputType) {
        const selection = window.getSelection ? window.getSelection() : null;
        if (!selection) return false;
        let range = selection.rangeCount ? selection.getRangeAt(0) : null;
        if (!range || (range.commonAncestorContainer !== target && !target.contains(range.commonAncestorContainer))) {
            ensureContentEditableSelection(target);
            range = selection.rangeCount ? selection.getRangeAt(0) : null;
        }
        if (!range) return false;
        range.deleteContents();
        const after = document.createRange();
        if (character === '\n') {
            const lineBreak = document.createElement('br');
            range.insertNode(lineBreak);
            after.setStartAfter(lineBreak);
        } else {
            const textNode = document.createTextNode(character);
            range.insertNode(textNode);
            after.setStart(textNode, textNode.length);
        }
        after.collapse(true);
        selection.removeAllRanges();
        selection.addRange(after);
        target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            composed: true,
            inputType,
            data: character
        }));
        return true;
    }

    function insertIntoContentEditable(target, character) {
        ensureContentEditableSelection(target);
        const inputType = character === '\n' ? 'insertLineBreak' : 'insertText';
        if (!dispatchBeforeInput(target, character, inputType)) return false;
        if (typeof document.execCommand === 'function') {
            try {
                const beforeText = target.textContent;
                const beforeHtml = target.innerHTML;
                const executed = character === '\n'
                    ? document.execCommand('insertLineBreak')
                    : document.execCommand('insertText', false, character);
                if (executed && (target.textContent !== beforeText || target.innerHTML !== beforeHtml)) return true;
            } catch {}
        }
        return insertContentEditableFallback(target, character, inputType);
    }

    function typeCharacter(target, character) {
        if (!target.isConnected) return false;
        const allowed = dispatchKeyboardEvent(target, 'keydown', character);
        let inserted = false;
        if (allowed) {
            if (isTextControl(target)) inserted = insertIntoTextControl(target, character);
            else inserted = insertIntoContentEditable(target, character);
        }
        dispatchKeyboardEvent(target, 'keyup', character);
        return inserted;
    }

    async function runHumanTyping(message, session) {
        const target = findEditableTarget();
        if (!target) {
            showToast('未找到可编辑输入框 / No editable field');
            return { success: false, reason: 'no-target' };
        }
        session.target = target;
        focusTarget(target);
        let clipboardResult = { text: '', error: null };
        let text = '';
        if (typeof message.directText === 'string' && message.directText.length > 0) {
            text = message.directText;
        } else {
            clipboardResult = await readClipboardText();
            if (session.cancelled) return { success: false, cancelled: true, typed: 0 };
            text = clipboardResult.text;
        }
        if (!text && typeof message.fallbackText === 'string' && message.fallbackText) {
            text = message.fallbackText;
        }
        if (!text) {
            const notice = clipboardResult.error
                ? '无法读取剪贴板，请先复制文本并允许剪贴板访问 / Clipboard read blocked'
                : '剪贴板为空 / Clipboard is empty';
            showToast(notice);
            return { success: false, reason: clipboardResult.error ? 'clipboard-unavailable' : 'empty' };
        }
        focusTarget(target);
        const normalizedText = normalizeTextForTarget(text, target);
        const limited = limitCharacters(normalizedText);
        const speed = normalizeSpeed(message.speed);
        let typed = 0;
        for (const character of limited.characters) {
            if (session.cancelled) break;
            await delay(computeCharacterDelay(character, speed), session);
            if (session.cancelled) break;
            if (!target.isConnected) {
                cancelSession(session);
                break;
            }
            if (typeCharacter(target, character)) typed += 1;
        }
        return {
            success: !session.cancelled,
            cancelled: session.cancelled,
            typed,
            truncated: limited.truncated
        };
    }

    async function startHumanTyping(message) {
        if (activeSession) {
            showToast('正在模拟输入中，按 Esc 可中断 / Human typing is already running');
            return { success: false, busy: true };
        }
        const session = { cancelled: false, timerId: null, wake: null, target: null, escapeHandler: null };
        activeSession = session;
        session.escapeHandler = createEscapeHandler(session);
        window.addEventListener('keydown', session.escapeHandler, true);
        try {
            return await runHumanTyping(message, session);
        } finally {
            if (session.escapeHandler) window.removeEventListener('keydown', session.escapeHandler, true);
            if (activeSession === session) activeSession = null;
        }
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!message) return;
        if (message.type === 'GEEKEZ_HUMAN_TYPING_NOTICE') {
            showToast(typeof message.message === 'string' ? message.message : '未找到可编辑输入框 / No editable field');
            sendResponse({ success: true });
            return;
        }
        if (message.type !== MESSAGE_TYPE) return;
        startHumanTyping(message)
            .then(result => sendResponse(result))
            .catch(error => {
                showToast('模拟输入失败 / Human typing failed');
                sendResponse({ success: false, error: String(error && error.message ? error.message : error) });
            });
        return true;
    });
})();
