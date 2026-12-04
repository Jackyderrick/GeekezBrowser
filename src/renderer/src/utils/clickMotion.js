const MAX_RIPPLES_PER_TARGET = 2
const RIPPLE_MAX_DIAMETER = 420
const RIPPLE_DIAMETER_RATIO = 2.1
const RIPPLE_FALLBACK_LIFETIME = 460

let clickMotionInstalled = false

function prefersReducedMotion() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
}

function removeRipple(ripple) {
    if (ripple.parentNode) ripple.remove()
}

function trimRipples(target) {
    const ripples = target.querySelectorAll('.click-ripple')
    if (ripples.length < MAX_RIPPLES_PER_TARGET) return
    ripples[0].remove()
}

function spawnRipple(target, rect, event) {
    const size = Math.min(RIPPLE_MAX_DIAMETER, Math.max(rect.width, rect.height) * RIPPLE_DIAMETER_RATIO)
    const ripple = document.createElement('span')
    ripple.className = 'click-ripple'
    ripple.setAttribute('aria-hidden', 'true')
    ripple.style.width = `${size}px`
    ripple.style.height = `${size}px`
    ripple.style.left = `${event.clientX - rect.left}px`
    ripple.style.top = `${event.clientY - rect.top}px`
    ripple.addEventListener('animationend', () => removeRipple(ripple), { once: true })
    setTimeout(() => removeRipple(ripple), RIPPLE_FALLBACK_LIFETIME)
    target.appendChild(ripple)
}

function handlePointerDown(event) {
    if (event.button !== 0) return
    if (prefersReducedMotion()) return
    const target = event.target?.closest?.('button, .tab-btn')
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true' || target.dataset.noRipple === 'true') return
    const rect = target.getBoundingClientRect()
    if (rect.width < 22 || rect.height < 20) return
    trimRipples(target)
    spawnRipple(target, rect, event)
}

export function installClickMotion() {
    if (clickMotionInstalled) return
    clickMotionInstalled = true
    document.addEventListener('pointerdown', handlePointerDown, { passive: true })
}
