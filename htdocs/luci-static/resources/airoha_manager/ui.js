'use strict';
'require baseclass';

/*
 * Shared UI layer for the airoha-manager views.
 *
 * Theme colours come from the LuCI theme's own CSS custom properties: Argon
 * 3.x (--surface-color, --border-color, --muted-text, --primary, ...) and
 * Bootstrap on OpenWrt 24.10/25.12 (--background-color-high, --border-color-high,
 * --text-color-medium, --primary-color-high, ...).  The root palette below
 * always maps to those tokens and falls back to a small built-in palette for
 * themes that expose none of them.  Only the fallback palette is repeated for
 * dark mode, under the selectors Argon, Bootstrap and common themes toggle, so
 * a theme switch is picked up by CSS with no JavaScript involvement.  Canvas
 * charts read their colours from the computed styles and repaint through
 * onThemeChange().
 */
var themeCSS = '\
:root{\
--am-fallback-card:#fff;--am-fallback-input:#f7f9fb;--am-fallback-canvas:#fbfcfd;--am-fallback-border:#d0d0d0;--am-fallback-muted:#666;--am-fallback-text:#222;--am-fallback-track:#e7e7e7;--am-fallback-grid:rgba(80,90,100,.18);--am-fallback-axis:#555;--am-fallback-shadow:rgba(40,65,90,.08);--am-fallback-overlay:rgba(0,0,0,.55);--am-fallback-dialog-shadow:0 18px 48px rgba(15,23,42,.22);--am-fallback-accent:#1976d2;--am-fallback-on-accent:#fff;\
--soc-card-bg:var(--surface-color,var(--background-color-high,var(--am-fallback-card)));\
--soc-border:var(--border-color,var(--border-color-high,var(--am-fallback-border)));\
--soc-muted:var(--muted-text,var(--text-color-medium,var(--am-fallback-muted)));\
--soc-text:var(--text-strong,var(--text-color-high,var(--am-fallback-text)));\
--soc-bar-track:var(--border-muted,var(--border-color-low,var(--am-fallback-track)));\
--soc-knob:var(--surface-raised,var(--background-color-high,var(--am-fallback-card)));\
--fan-card-bg:var(--soc-card-bg);--fan-border:var(--soc-border);--fan-muted:var(--soc-muted);--fan-text:var(--soc-text);--fan-track:var(--soc-bar-track);\
--fan-input-bg:var(--input-bg,var(--background-color-low,var(--am-fallback-input)));\
--fan-canvas-bg:var(--surface-inset,var(--background-color-low,var(--am-fallback-canvas)));\
--fan-grid:var(--border-color,var(--border-color-medium,var(--am-fallback-grid)));\
--fan-axis:var(--muted-text,var(--text-color-medium,var(--am-fallback-axis)));\
--fan-shadow:var(--am-fallback-shadow);\
--am-dialog-bg:var(--surface-raised,var(--background-color-high,var(--am-fallback-card)));\
--am-dialog-border:var(--border-color,var(--border-color-high,var(--am-fallback-border)));\
--am-dialog-text:var(--text-strong,var(--text-color-high,var(--am-fallback-text)));\
--am-dialog-muted:var(--muted-text,var(--text-color-medium,var(--am-fallback-muted)));\
--am-dialog-input-bg:var(--input-bg,var(--background-color-low,var(--am-fallback-input)));\
--am-dialog-shadow:var(--am-fallback-dialog-shadow);\
--am-overlay-bg:var(--am-fallback-overlay);\
--am-primary:var(--primary,var(--primary-color-high,var(--am-fallback-accent)));\
--am-on-primary:var(--text-on-accent,var(--on-primary-color,var(--am-fallback-on-accent)));\
}\
@media (prefers-color-scheme:dark){\
:root:not([data-argon-mode="light"]):not([data-darkmode="false"]){\
--am-fallback-card:#1e1e1e;--am-fallback-input:#252525;--am-fallback-canvas:#191919;--am-fallback-border:#333;--am-fallback-muted:#a3a3a3;--am-fallback-text:#ececec;--am-fallback-track:#333;--am-fallback-grid:rgba(255,255,255,.14);--am-fallback-axis:#b5b5b5;--am-fallback-shadow:rgba(0,0,0,.24);--am-fallback-overlay:rgba(0,0,0,.7);--am-fallback-dialog-shadow:0 18px 48px rgba(0,0,0,.55);--am-fallback-accent:#4da1c0;--am-fallback-on-accent:#101010;\
}\
}\
:root[data-argon-mode="dark"],:root[data-darkmode="true"],:root[data-theme="dark"],:root[data-scheme="dark"],:root.dark{\
--am-fallback-card:#1e1e1e;--am-fallback-input:#252525;--am-fallback-canvas:#191919;--am-fallback-border:#333;--am-fallback-muted:#a3a3a3;--am-fallback-text:#ececec;--am-fallback-track:#333;--am-fallback-grid:rgba(255,255,255,.14);--am-fallback-axis:#b5b5b5;--am-fallback-shadow:rgba(0,0,0,.24);--am-fallback-overlay:rgba(0,0,0,.7);--am-fallback-dialog-shadow:0 18px 48px rgba(0,0,0,.55);--am-fallback-accent:#4da1c0;--am-fallback-on-accent:#101010;\
}\
@keyframes am-sheet-up{from{transform:translateY(18px);opacity:.4}to{transform:translateY(0);opacity:1}}\
@keyframes am-sheet-in{from{transform:translateY(100%)}to{transform:translateY(0)}}\
/* Collapsible status header: desktop keeps the dashboard cards, mobile gets one compact control. */\
.am-status-header{display:none}\
/* Custom dialog / bottom sheet */\
.airoha-dialog-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:var(--am-overlay-bg);opacity:0;transition:opacity .18s ease;-webkit-tap-highlight-color:transparent}\
.airoha-dialog-overlay.is-open{opacity:1}\
.airoha-dialog{width:100%;max-width:420px;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:auto;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:18px;border:1px solid var(--am-dialog-border);border-radius:14px;background:var(--am-dialog-bg);color:var(--am-dialog-text);box-shadow:var(--am-dialog-shadow);transform:translateY(8px) scale(.98);transition:transform .18s ease;-webkit-overflow-scrolling:touch;font-family:var(--airoha-font-ui,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif)}\
.airoha-dialog-overlay.is-open .airoha-dialog{transform:none}\
.airoha-dialog-handle{display:none;width:40px;height:4px;border-radius:999px;background:var(--am-dialog-border);margin:-6px auto 0;flex:0 0 auto}\
.airoha-dialog-title{margin:0;font-size:16px;line-height:1.4;font-weight:600;color:var(--am-dialog-text);overflow-wrap:anywhere}\
.airoha-dialog-message{margin:0;font-size:14px;line-height:1.55;color:var(--am-dialog-text);overflow-wrap:anywhere}\
.airoha-dialog-input{width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1px solid var(--am-dialog-border);border-radius:9px;background:var(--am-dialog-input-bg);color:var(--am-dialog-text);font:inherit;font-size:16px;line-height:1.4;outline:0}\
.airoha-dialog-input::placeholder{color:var(--am-dialog-muted)}\
.airoha-dialog-input:focus{border-color:var(--am-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--am-primary) 20%,transparent)}\
.airoha-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}\
.airoha-dialog .airoha-dialog-btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:8px 16px;border:1px solid var(--am-dialog-border);border-radius:9px;background:var(--am-dialog-input-bg);color:var(--am-dialog-text);font:inherit;font-size:14px;font-weight:600;line-height:1.3;cursor:pointer;box-sizing:border-box;white-space:normal;-webkit-tap-highlight-color:transparent}\
.airoha-dialog .airoha-dialog-btn:focus-visible{outline:0;border-color:var(--am-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--am-primary) 20%,transparent)}\
.airoha-dialog .airoha-dialog-btn.airoha-dialog-primary{background:var(--am-primary);border-color:var(--am-primary);color:var(--am-on-primary)}\
.airoha-dialog-open{overflow:hidden}\
/* Mobile-first refinements */\
@media(max-width:640px){\
.cbi-map.airoha-page{box-sizing:border-box;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px);padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))}\
.am-status-header{display:block;position:sticky;top:calc(env(safe-area-inset-top,0px) + var(--am-header-offset,0px));z-index:20;margin:0 0 10px;background:var(--soc-card-bg);border:1px solid var(--soc-border);border-radius:10px;box-shadow:0 4px 14px var(--fan-shadow);overflow:hidden;-webkit-backdrop-filter:saturate(1.2) blur(10px);backdrop-filter:saturate(1.2) blur(10px)}\
.am-status-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;margin:0;padding:10px 12px;border:0;border-radius:10px;background:transparent;color:var(--soc-text);font:inherit;text-align:left;cursor:pointer;box-sizing:border-box;-webkit-tap-highlight-color:transparent}\
.am-status-toggle:focus-visible{outline:2px solid var(--am-primary);outline-offset:-2px}\
.am-status-dot{width:8px;height:8px;border-radius:50%;flex:0 0 auto;background:var(--am-primary)}\
.am-status-heading{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}\
.am-status-title{font-size:11px;line-height:1.3;font-weight:600;letter-spacing:.2px;text-transform:uppercase;color:var(--soc-muted)}\
.am-status-summary{font-size:14px;line-height:1.35;font-weight:600;color:var(--soc-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.am-status-chevron{width:8px;height:8px;flex:0 0 auto;margin:0 4px 4px 0;border-right:2px solid var(--soc-muted);border-bottom:2px solid var(--soc-muted);transform:rotate(45deg);transition:transform .2s ease}\
.am-status-toggle[aria-expanded="true"] .am-status-chevron{transform:rotate(-135deg);margin-bottom:-2px}\
.am-status-panel{padding:0 12px 12px;border-top:1px solid var(--soc-border)}\
.am-status-panel[hidden]{display:none!important}\
.am-status-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding-top:10px}\
.am-status-item{display:flex;flex-direction:column;gap:2px;min-width:0;padding:8px 10px;border:1px solid var(--soc-border);border-left:3px solid var(--am-item-accent,var(--soc-border));border-radius:8px;background:var(--soc-card-bg);box-sizing:border-box}\
.am-status-item.is-clickable{cursor:pointer}\
.am-status-item.is-clickable:focus-visible{outline:2px solid var(--am-primary);outline-offset:1px}\
.am-status-item-label{font-size:10px;line-height:1.3;font-weight:600;letter-spacing:0;text-transform:uppercase;color:var(--soc-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.am-status-item-value{font-size:15px;line-height:1.25;font-weight:700;font-family:var(--airoha-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.am-status-item-sub{font-size:11px;line-height:1.35;color:var(--soc-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.airoha-dialog-overlay{align-items:flex-end;justify-content:stretch;padding:0}\
.airoha-dialog{width:100%;min-width:0;max-width:none;max-height:88vh;max-height:88dvh;border-width:1px 0 0;border-radius:18px 18px 0 0;padding:16px calc(16px + env(safe-area-inset-right,0px)) calc(16px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px));transform:translateY(100%)}\
.airoha-dialog-handle{display:block}\
.airoha-dialog-actions{flex-direction:column-reverse;align-items:stretch}\
.airoha-dialog .airoha-dialog-btn{width:100%;min-height:46px;font-size:15px}\
/* LuCI page action footer: one full-width column on narrow screens. */\
body:has(.airoha-page) .cbi-page-actions{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:8px!important;float:none!important;padding:12px calc(12px + env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) calc(12px + env(safe-area-inset-left,0px))!important;text-align:stretch!important;box-sizing:border-box!important}\
body:has(.airoha-page) .cbi-page-actions > *,body:has(.airoha-page) .cbi-page-actions > form,body:has(.airoha-page) .cbi-page-actions .btn,body:has(.airoha-page) .cbi-page-actions .cbi-button{display:flex!important;align-items:center;justify-content:center;width:100%!important;max-width:100%!important;min-height:44px;margin:0!important;float:none!important;box-sizing:border-box!important;white-space:normal!important}\
/* LuCI modals (Changes / Save confirmation, ...) become bottom drawers too. */\
body.modal-overlay-active:has(.airoha-page) #modal_overlay{display:flex!important;align-items:flex-end!important;justify-content:center!important;padding:0!important}\
body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal{width:100%!important;max-width:100%!important;min-width:0!important;margin:0!important;max-height:88vh;max-height:88dvh;overflow-y:auto!important;box-sizing:border-box!important;border-radius:18px 18px 0 0!important;padding:18px calc(16px + env(safe-area-inset-right,0px)) calc(16px + env(safe-area-inset-bottom,0px)) calc(16px + env(safe-area-inset-left,0px))!important;animation:am-sheet-in .22s ease-out}\
body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal::before{content:"";display:block;flex:0 0 auto;width:40px;height:4px;margin:0 auto 12px;border-radius:999px;background:var(--soc-border)}\
body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal .button-row,body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal > .right:has(> :is(.btn,.cbi-button)){display:flex!important;flex-direction:column-reverse!important;align-items:stretch!important;justify-content:stretch!important;gap:8px!important;width:100%!important;padding-top:4px!important}\
body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal .button-row > *,body.modal-overlay-active:has(.airoha-page) #modal_overlay > .modal > .right:has(> :is(.btn,.cbi-button)) > *{width:100%!important;max-width:100%!important;flex:1 1 auto!important;min-height:44px!important;margin:0!important;box-sizing:border-box!important}\
/* Form rows: label above field, one column. LED control keeps its checkbox row. */\
.airoha-page:not(.led-control) .cbi-value{display:block!important;grid-template-columns:minmax(0,1fr)!important;padding:11px 0}\
.airoha-page:not(.led-control) .cbi-value-title{display:block!important;float:none!important;width:auto!important;max-width:100%!important;margin:0 0 7px!important;padding:0!important;text-align:left!important;white-space:normal!important}\
.airoha-page:not(.led-control) .cbi-value-field{display:block!important;float:none!important;width:100%!important;margin:0!important;padding:0!important;text-align:left!important}\
.airoha-page:not(.led-control) .cbi-value-field input,.airoha-page:not(.led-control) .cbi-value-field select,.airoha-page:not(.led-control) .cbi-value-field textarea,.airoha-page:not(.led-control) .cbi-input-text,.airoha-page:not(.led-control) .cbi-input-select{width:100%!important;max-width:100%!important;box-sizing:border-box}\
.airoha-page .cbi-value.hidden{display:none!important}\
/* Keep native form controls from zooming on iOS. */\
.airoha-page .cbi-value-field input:not([type="checkbox"]):not([type="radio"]),.airoha-page .cbi-value-field select,.airoha-page .cbi-value-field textarea,.airoha-page .cbi-input-text,.airoha-page .cbi-input-select{font-size:16px!important}\
}\
';

var _themeListeners = [];
var _themeObserver = null;
var _themeTimer = null;
var _themeSignature = null;
var _viewportDone = false;
var _statusSeq = 0;
var _dialogSeq = 0;
var _resizeBound = false;

function updateHeaderOffset() {
	if (typeof document === 'undefined' || !document.documentElement) return;
	var offset = 0;
	try {
		var header = document.querySelector('header.ut, header');
		if (header) {
			var style = window.getComputedStyle(header);
			if (style && (style.position === 'sticky' || style.position === 'fixed')) {
				var rect = header.getBoundingClientRect ? header.getBoundingClientRect() : null;
				offset = Math.max(0, Math.round((rect && rect.height) || header.offsetHeight || 0));
			}
		}
	} catch (e) { offset = 0; }
	document.documentElement.style.setProperty('--am-header-offset', offset + 'px');
}

function el(tag, cls, text) {
	var node = document.createElement(tag);
	if (cls) node.className = cls;
	if (text != null) node.textContent = text;
	return node;
}

function injectStyle() {
	if (typeof document === 'undefined') return;
	var style = document.getElementById('airoha-manager-theme-css');
	if (!style) {
		style = document.createElement('style');
		style.id = 'airoha-manager-theme-css';
		style.textContent = themeCSS;
		var host = document.head || document.documentElement;
		if (host) host.appendChild(style);
	} else if (!style.textContent) {
		style.textContent = themeCSS;
	}
}

function ensureViewport() {
	if (_viewportDone || typeof document === 'undefined') return;
	_viewportDone = true;
	var meta = document.querySelector ? document.querySelector('meta[name="viewport"]') : null;
	if (!meta) {
		meta = document.createElement('meta');
		meta.setAttribute('name', 'viewport');
		meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
		var host = document.head || document.documentElement;
		if (host) host.appendChild(meta);
		return;
	}
	var content = meta.getAttribute('content') || '';
	if (!/viewport-fit\s*=\s*cover/i.test(content)) {
		content = content.replace(/^\s+|\s+$/g, '');
		meta.setAttribute('content', content ? content + ', viewport-fit=cover' : 'width=device-width, initial-scale=1, viewport-fit=cover');
	}
}

function isDarkTheme() {
	var root = document.documentElement;
	if (root) {
		var argon = root.getAttribute('data-argon-mode');
		if (argon === 'dark') return true;
		if (argon === 'light') return false;
		var boot = root.getAttribute('data-darkmode');
		if (boot === 'true') return true;
		if (boot === 'false') return false;
		var themed = root.getAttribute('data-theme') || root.getAttribute('data-scheme');
		if (themed === 'dark') return true;
		if (themed === 'light') return false;
		try {
			var scheme = window.getComputedStyle(root).colorScheme || '';
			if (/dark/i.test(scheme) && !/light/i.test(scheme)) return true;
			if (/light/i.test(scheme) && !/dark/i.test(scheme)) return false;
		} catch (e) { /* computed styles unavailable */ }
	}
	var target = document.body || root;
	if (target) {
		try {
			var bg = window.getComputedStyle(target).backgroundColor || '';
			var m = bg.match(/\d+/g);
			if (m && m.length >= 3) {
				var a = m.length >= 4 ? parseFloat(m[3]) : 1;
				if (a >= 0.1)
					return (parseInt(m[0], 10) * 299 + parseInt(m[1], 10) * 587 + parseInt(m[2], 10) * 114) / 1000 < 128;
			}
		} catch (e) { /* ignore */ }
	}
	try {
		return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
	} catch (e) {
		return false;
	}
}

function themeSignature() {
	var sig = '';
	var root = document.documentElement;
	var body = document.body;
	if (root) {
		sig += (root.getAttribute('data-argon-mode') || '') + '|' +
		       (root.getAttribute('data-darkmode') || '') + '|' +
		       (root.getAttribute('data-theme') || '') + '|' +
		       (root.getAttribute('data-scheme') || '') + '|' +
		       (root.className || '') + '|';
	}
	if (body) sig += (body.className || '') + '|';
	try {
		var cs = window.getComputedStyle(root || body);
		sig += (cs.colorScheme || '') + '|' +
		       (cs.getPropertyValue('--soc-card-bg') || '') + '|' +
		       (cs.getPropertyValue('--soc-text') || '') + '|';
	} catch (e) { /* ignore */ }
	try {
		if (body) {
			var bs = window.getComputedStyle(body);
			sig += (bs.colorScheme || '') + '|' + (bs.backgroundColor || '') + '|' + (bs.color || '') + '|';
		}
	} catch (e) { /* ignore */ }
	try {
		if (window.matchMedia) sig += window.matchMedia('(prefers-color-scheme: dark)').matches ? '1' : '0';
	} catch (e) { /* ignore */ }
	return sig;
}

function notifyThemeChange() {
	var sig = themeSignature();
	if (sig === _themeSignature) return;
	_themeSignature = sig;
	var dark = isDarkTheme();
	_themeListeners.slice().forEach(function(cb) {
		try { cb(dark); } catch (e) {
			if (typeof console !== 'undefined' && console.error) console.error('[airoha_manager] theme listener error:', e);
		}
	});
}

function scheduleThemeCheck() {
	if (_themeTimer !== null) return;
	_themeTimer = setTimeout(function() {
		_themeTimer = null;
		updateHeaderOffset();
		notifyThemeChange();
	}, 0);
}

function observeTheme() {
	if (_themeObserver || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
	if (!document.documentElement) return;
	_themeSignature = themeSignature();
	try {
		_themeObserver = new MutationObserver(scheduleThemeCheck);
		_themeObserver.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class', 'style', 'data-argon-mode', 'data-darkmode', 'data-theme', 'data-scheme']
		});
		if (document.body) {
			_themeObserver.observe(document.body, {
				attributes: true,
				attributeFilter: ['class', 'style', 'data-argon-mode', 'data-darkmode', 'data-theme', 'data-scheme']
			});
		}
		if (document.head) {
			_themeObserver.observe(document.head, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ['media', 'href', 'disabled', 'class']
			});
		}
	} catch (e) {
		_themeObserver = null;
		return;
	}
	try {
		if (window.matchMedia) {
			var mq = window.matchMedia('(prefers-color-scheme: dark)');
			if (mq && mq.addEventListener) mq.addEventListener('change', scheduleThemeCheck);
			else if (mq && mq.addListener) mq.addListener(scheduleThemeCheck);
		}
	} catch (e) { /* ignore */ }
}

function install() {
	if (typeof document === 'undefined') return;
	injectStyle();
	ensureViewport();
	observeTheme();
	updateHeaderOffset();
	if (!_resizeBound && typeof window !== 'undefined' && window.addEventListener) {
		_resizeBound = true;
		window.addEventListener('resize', updateHeaderOffset);
	}
}

function onThemeChange(cb) {
	if (typeof cb !== 'function') return function() {};
	install();
	_themeListeners.push(cb);
	return function() {
		var i = _themeListeners.indexOf(cb);
		if (i !== -1) _themeListeners.splice(i, 1);
	};
}

function statusHeader(title, opts) {
	opts = opts || {};
	var panelId = opts.id ? opts.id + '-panel' : 'airoha-status-panel-' + (++_statusSeq);
	var root = el('div', 'am-status-header');
	var dot = el('span', 'am-status-dot');
	dot.setAttribute('aria-hidden', 'true');
	var heading = el('span', 'am-status-heading');
	var titleEl = el('span', 'am-status-title', title || '');
	var summaryEl = el('span', 'am-status-summary', '');
	heading.appendChild(titleEl);
	heading.appendChild(summaryEl);
	var chevron = el('span', 'am-status-chevron');
	chevron.setAttribute('aria-hidden', 'true');
	var toggle = el('button', 'am-status-toggle');
	toggle.type = 'button';
	toggle.setAttribute('aria-expanded', 'false');
	toggle.setAttribute('aria-controls', panelId);
	toggle.appendChild(dot);
	toggle.appendChild(heading);
	toggle.appendChild(chevron);
	var panel = el('div', 'am-status-panel');
	panel.id = panelId;
	panel.hidden = true;
	panel.setAttribute('aria-hidden', 'true');
	var grid = el('div', 'am-status-grid');
	panel.appendChild(grid);
	root.appendChild(toggle);
	root.appendChild(panel);

	var open = false;
	function setOpen(value) {
		open = !!value;
		toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
		panel.hidden = !open;
		panel.setAttribute('aria-hidden', open ? 'false' : 'true');
	}
	toggle.addEventListener('click', function() { setOpen(!open); });

	function update(summary, items, color) {
		if (summaryEl) summaryEl.textContent = summary || '';
		if (dot) {
			dot.style.background = color || '';
			dot.style.boxShadow = color ? '0 0 0 4px color-mix(in srgb, ' + color + ' 16%, transparent)' : '';
		}
		while (grid.firstChild) grid.removeChild(grid.firstChild);
		(items || []).forEach(function(item) {
			if (!item) return;
			var cell = el('div', 'am-status-item');
			if (item.color) cell.style.setProperty('--am-item-accent', item.color);
			cell.appendChild(el('span', 'am-status-item-label', item.label || ''));
			var value = el('span', 'am-status-item-value', item.value || '');
			if (item.color) value.style.color = item.color;
			cell.appendChild(value);
			if (item.sub) cell.appendChild(el('span', 'am-status-item-sub', item.sub));
			if (typeof item.onClick === 'function') {
				cell.classList.add('is-clickable');
				cell.setAttribute('role', 'button');
				cell.tabIndex = 0;
				if (item.title) cell.title = item.title;
				cell.addEventListener('click', item.onClick);
				cell.addEventListener('keydown', function(ev) {
					if (ev.key === 'Enter' || ev.key === ' ') {
						ev.preventDefault();
						item.onClick(ev);
					}
				});
			}
			grid.appendChild(cell);
		});
	}

	if (opts.summary || opts.items) update(opts.summary || '', opts.items || [], opts.color || '');

	return {
		el: root,
		update: update,
		setOpen: setOpen,
		panel: panel
	};
}

function showDialog(opts) {
	opts = opts || {};
	return new Promise(function(resolve) {
		var doc = document;
		var titleId = 'airoha-dialog-title-' + (++_dialogSeq);
		var overlay = el('div', 'airoha-dialog-overlay');
		var dialog = el('div', 'airoha-dialog');
		dialog.setAttribute('role', 'dialog');
		dialog.setAttribute('aria-modal', 'true');
		dialog.setAttribute('aria-labelledby', titleId);
		dialog.appendChild(el('div', 'airoha-dialog-handle'));

		var titleEl = el('div', 'airoha-dialog-title', opts.title || '');
		titleEl.id = titleId;
		dialog.appendChild(titleEl);

		if (opts.message) dialog.appendChild(el('div', 'airoha-dialog-message', opts.message));

		var input = null;
		if (opts.input) {
			input = el('input', 'airoha-dialog-input');
			input.type = 'text';
			input.value = opts.value != null ? String(opts.value) : '';
			if (opts.placeholder) input.placeholder = opts.placeholder;
			if (opts.inputMode) input.setAttribute('inputmode', opts.inputMode);
			if (opts.autocomplete) input.setAttribute('autocomplete', opts.autocomplete);
			dialog.appendChild(input);
		}

		var actions = el('div', 'airoha-dialog-actions');
		var cancelValue = opts.cancelValue !== undefined ? opts.cancelValue : (opts.input ? null : false);
		var closed = false;
		var previousFocus = doc.activeElement || null;

		function focusables() {
			try {
				return Array.prototype.slice.call(dialog.querySelectorAll('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(function(node) {
					return !node.disabled;
				});
			} catch (e) {
				return [];
			}
		}

		function onKey(ev) {
			if (ev.key === 'Escape') {
				ev.preventDefault();
				close(cancelValue);
			} else if (ev.key === 'Tab') {
				var list = focusables();
				if (!list.length) return;
				var first = list[0], last = list[list.length - 1];
				if (ev.shiftKey && doc.activeElement === first) {
					ev.preventDefault();
					if (last.focus) last.focus();
				} else if (!ev.shiftKey && doc.activeElement === last) {
					ev.preventDefault();
					if (first.focus) first.focus();
				}
			} else if (ev.key === 'Enter') {
				if (input) {
					if (ev.target === input) {
						ev.preventDefault();
						close(input.value.replace(/^\s+|\s+$/g, ''));
					}
				} else if (!ev.target || ev.target.tagName !== 'BUTTON' || ev.target === okBtn) {
					ev.preventDefault();
					close(opts.input ? null : true);
				}
			}
		}

		function close(value) {
			if (closed) return;
			closed = true;
			doc.removeEventListener('keydown', onKey, true);
			if (doc.body) doc.body.classList.remove('airoha-dialog-open');
			if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
			try {
				if (previousFocus && previousFocus.focus) previousFocus.focus();
			} catch (e) { /* ignore */ }
			resolve(value);
		}

		var okBtn = el('button', 'cbi-button airoha-dialog-btn airoha-dialog-primary', opts.okLabel || _('OK'));
		okBtn.type = 'button';
		okBtn.addEventListener('click', function() {
			close(input ? input.value.replace(/^\s+|\s+$/g, '') : true);
		});

		if (opts.showCancel !== false) {
			var cancelBtn = el('button', 'cbi-button airoha-dialog-btn', opts.cancelLabel || _('Cancel'));
			cancelBtn.type = 'button';
			cancelBtn.addEventListener('click', function() { close(cancelValue); });
			actions.appendChild(cancelBtn);
		}
		actions.appendChild(okBtn);
		dialog.appendChild(actions);
		overlay.appendChild(dialog);

		overlay.addEventListener('click', function(ev) {
			if (ev.target === overlay) close(cancelValue);
		});

		if (doc.body) doc.body.classList.add('airoha-dialog-open');
		var host = doc.body || doc.documentElement;
		if (!host) { resolve(cancelValue); return; }
		host.appendChild(overlay);
		doc.addEventListener('keydown', onKey, true);

		var raf = (typeof window !== 'undefined' && window.requestAnimationFrame) || function(fn) { return setTimeout(fn, 0); };
		raf(function() { overlay.classList.add('is-open'); });

		var focusTarget = input || okBtn;
		if (focusTarget && focusTarget.focus) {
			try {
				focusTarget.focus();
				if (input && input.select) input.select();
			} catch (e) { /* ignore */ }
		}
	});
}

function prompt(title, value, opts) {
	opts = opts || {};
	return showDialog({
		title: title,
		message: opts.message || '',
		input: true,
		value: value,
		placeholder: opts.placeholder || '',
		inputMode: opts.inputMode || '',
		okLabel: opts.okLabel || _('OK'),
		cancelLabel: opts.cancelLabel || _('Cancel'),
		cancelValue: null
	});
}

function alert(title, message, opts) {
	opts = opts || {};
	return showDialog({
		title: title,
		message: message || '',
		input: false,
		showCancel: false,
		okLabel: opts.okLabel || _('OK'),
		cancelValue: false
	});
}

return baseclass.extend({
	themeCSS: themeCSS,
	install: install,
	onThemeChange: onThemeChange,
	themeSignature: themeSignature,
	isDarkTheme: isDarkTheme,
	statusHeader: statusHeader,
	dialog: showDialog,
	prompt: prompt,
	alert: alert
});
