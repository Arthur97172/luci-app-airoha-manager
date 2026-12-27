'use strict';
'require view';
'require poll';
'require rpc';
'require ui';

/* ── Drop-delta tracking (all counters are cumulative since interface up) ── */
var _prevPseDrops    = null;
var _prevCdmHwfDrops = null;
var _prevBridgeDrops = null;
var _prevEthBytes    = {};    // iface -> {tx, rx, time}
var _maxEthMbps      = {};    // iface -> peak Mbps seen; grows, never shrinks
var _prevWanRxErrors = null;  // cumulative WAN rx errors from the previous sample
var _prevWanTxErrors = null;  // cumulative WAN tx errors from the previous sample

/* ── RPC Declarations ── */
var callGetOverview     = rpc.declare({ object: 'luci.airoha_manager', method: 'getOverview' });
var callGetPingTarget    = rpc.declare({ object: 'luci.airoha_manager', method: 'getPingTarget' });
var callSetPingTarget    = rpc.declare({ object: 'luci.airoha_manager', method: 'setPingTarget', params: ['target'] });

/* ── Theme-adaptive CSS ── */
var themeCSS = '\
.soc-card{background:var(--soc-card-bg);border:1px solid var(--soc-border);border-radius:8px;padding:14px;transition:border-color .3s}\
.soc-card-accent{border-left-width:3px;border-left-style:solid}\
.soc-muted{color:var(--soc-muted)}\
.soc-text{color:var(--soc-text)}\
.soc-label{font-size:12px;line-height:1.4;color:var(--soc-muted)}\
.soc-bar-track{background:var(--soc-bar-track);border-radius:4px;overflow:hidden}\
.soc-pse-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}\
.soc-pse-cell{background:var(--soc-card-bg);border:1px solid var(--soc-border);border-radius:5px;padding:6px 8px;font-size:12px;line-height:1.4}\
.soc-band-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}\
.soc-gdm-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:10px}\
.soc-cdm-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:10px}\
.flowsense-dashboard{--airoha-font-ui:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;--airoha-font-mono:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",Menlo,monospace;font-family:var(--airoha-font-ui);font-size:13px;line-height:1.5;letter-spacing:0;color:var(--soc-text);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}\
.flowsense-dashboard h2{margin:0 0 14px;font-family:var(--airoha-font-ui);font-size:22px;line-height:1.3;font-weight:600;letter-spacing:0;color:var(--soc-text)}\
.flowsense-dashboard .cbi-button,.flowsense-dashboard .cbi-input-select,.flowsense-dashboard input{font-family:var(--airoha-font-ui);font-size:13px!important;line-height:1.4;letter-spacing:0}\
.flowsense-dashboard svg text{font-family:var(--airoha-font-mono)!important;letter-spacing:0!important;font-variant-numeric:tabular-nums}\
.compass-wrap{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));align-items:center;gap:8px;padding:4px 0}\
.eth-gauge-wrap{display:flex;flex-direction:row;gap:8px;flex-wrap:wrap;margin-top:8px}\
.compass-gauge-wrap{width:100%;min-width:0;display:flex;justify-content:center;align-items:center}\
.compass-gauge-wrap>svg{width:100%!important;max-width:none!important;display:block}\
.compass-svg-wrap{width:100%;max-width:none}\
.compass-cards{display:flex;flex-direction:row;gap:8px;flex-wrap:wrap;margin-top:12px;margin-bottom:4px}\
.compass-card{background:var(--soc-card-bg);border:1px solid var(--soc-border);border-left:3px solid var(--compass-card-accent,var(--soc-border));border-radius:8px;padding:10px 14px;flex:1;min-width:140px;transition:border-color .3s}\
.compass-card-title{font-size:11px;line-height:1.35;text-transform:uppercase;letter-spacing:0;color:var(--soc-muted);margin-bottom:4px;font-family:var(--airoha-font-ui);font-weight:600}\
.compass-card-value{font-size:20px;font-weight:700;line-height:1.15;font-family:var(--airoha-font-mono);font-variant-numeric:tabular-nums}\
.compass-card-sub{font-size:12px;line-height:1.4;color:var(--soc-muted);margin-top:3px}\
.mode-status-grid{display:grid;grid-template-columns:minmax(210px,1.45fr) repeat(4,minmax(125px,1fr));gap:8px;margin-top:10px}\
.mode-status-card{background:var(--soc-card-bg);border:1px solid var(--soc-border);border-left:3px solid var(--soc-border);border-radius:8px;padding:9px 14px;min-width:0;min-height:70px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;transition:border-color .3s}\
.mode-status-card.mode-ap{border-left-color:#00c8ff}\
.mode-status-card.mode-router{border-left-color:#00cc44}\
.mode-status-card.mode-detecting{border-left-color:#b45309}\
.mode-status-card.accel-on{border-left-color:#00cc44}\
.mode-status-card.accel-off{border-left-color:#6b7280}\
.mode-status-card .compass-card-title{line-height:1.25}\
.mode-status-card .compass-card-value{font-size:18px;line-height:1.25}\
.mode-status-card .compass-card-sub{line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
@media(max-width:1050px){.compass-wrap{grid-template-columns:repeat(3,minmax(0,1fr))}.mode-status-grid{grid-template-columns:repeat(3,minmax(150px,1fr))}}\
@media(max-width:640px){.compass-wrap{grid-template-columns:repeat(2,minmax(0,1fr))}.mode-status-grid{grid-template-columns:repeat(2,minmax(140px,1fr))}.mode-status-card:first-child{grid-column:1/-1}}\
.alert-wrap{margin-bottom:8px}\
.alert-item{display:flex;align-items:flex-start;gap:10px;padding:8px 12px;border-radius:5px;margin-bottom:5px;font-size:13px}\
.alert-warning{border-left:3px solid #f5a623;background:rgba(245,166,35,0.1)}\
.alert-error{border-left:3px solid #d0021b;background:rgba(208,2,27,0.1)}\
.alert-icon{font-size:16px;line-height:1;flex-shrink:0;margin-top:1px}\
.alert-title{font-weight:600;margin-bottom:2px}\
.alert-msg{font-size:12px;color:var(--soc-muted)}\
@keyframes sqm-pulse{0%{opacity:0.2}50%{opacity:1}100%{opacity:0.2}}\
.ppe-terminal{background:var(--soc-card-bg);border:1px solid var(--soc-border);border-left:3px solid #00c8ff;border-radius:8px;overflow:hidden;display:flex;flex-direction:column;flex:1;min-width:220px;max-width:100%;box-sizing:border-box}\
.ppe-terminal-bar{background:color-mix(in srgb,var(--soc-card-bg) 88%,var(--soc-border));padding:8px 12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--soc-border);flex-shrink:0}\
.ppe-terminal-dot{width:7px;height:7px;border-radius:50%;display:inline-block;flex-shrink:0;background:#00c8ff;box-shadow:0 0 6px rgba(0,200,255,.45)}\
.ppe-terminal-title{color:var(--soc-text);font-size:12px;line-height:1.4;font-weight:600;letter-spacing:0;font-family:var(--airoha-font-ui);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}\
.ppe-pause-button{min-width:72px;flex:0 0 auto;padding:4px 12px!important}\
.ppe-terminal-body{padding:10px 12px;overflow:auto;flex:1;min-width:0;width:100%;max-width:100%;min-height:200px;box-sizing:border-box;color:var(--soc-text)}\
.ppe-flow-content{width:100%;min-width:0;font-family:var(--airoha-font-mono);font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}\
.ppe-flow-section+.ppe-flow-section{margin-top:14px}\
.ppe-flow-summary{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:6px}\
.ppe-flow-kind{font-weight:700}\
.ppe-flow-total{color:var(--soc-text)}\
.ppe-flow-meta,.ppe-flow-more,.ppe-flow-empty,.ppe-flow-footer{color:var(--soc-muted)}\
.ppe-flow-table-wrap{width:100%;max-width:100%;overflow-x:auto}\
.ppe-flow-table{width:100%;border-collapse:collapse;table-layout:fixed;font:inherit;color:var(--soc-text)}\
.ppe-flow-table th,.ppe-flow-table td{box-sizing:border-box;text-align:left;vertical-align:top;padding:5px 6px;border-bottom:1px solid var(--soc-border)}\
.ppe-flow-table th{color:var(--soc-muted);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.ppe-flow-table td{white-space:normal;overflow-wrap:anywhere;word-break:break-word}\
.ppe-flow-more,.ppe-flow-empty{padding:6px}\
.ppe-flow-footer{margin-top:12px}\
@media(max-width:700px){.ppe-flow-table colgroup,.ppe-flow-table thead{display:none}.ppe-flow-table,.ppe-flow-table tbody{display:block;width:100%}.ppe-flow-table tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 10px;padding:8px 0;border-bottom:1px solid var(--soc-border)}.ppe-flow-table td{display:block;width:auto!important;min-width:0;padding:0;border:0}.ppe-flow-table td:before{content:attr(data-label);display:block;margin-bottom:2px;color:var(--soc-muted);font-size:10px;font-weight:600}.ppe-flow-table td.ppe-flow-wide{grid-column:1/-1}}\
';

function isDarkMode() {
	var els = [document.body, document.querySelector('.main-content'), document.querySelector('#maincontent'), document.querySelector('.cbi-map')];
	for (var i = 0; i < els.length; i++) {
		if (!els[i]) continue;
		var bg = window.getComputedStyle(els[i]).backgroundColor;
		var m = bg.match(/\d+/g);
		if (m && m.length >= 3) {
			var a = m.length >= 4 ? parseFloat(m[3]) : 1;
			if (a < 0.1) continue;
			var lum = (parseInt(m[0]) * 299 + parseInt(m[1]) * 587 + parseInt(m[2]) * 114) / 1000;
			return lum < 128;
		}
	}
	var sheets = document.querySelectorAll('link[href*="dark"], link[href*="glass"]');
	return sheets.length > 0;
}

var _lastDarkMode = null;

function injectCSS() {
	var el = document.getElementById('soc-theme-css');
	if (!el) { el = document.createElement('style'); el.id = 'soc-theme-css'; document.head.appendChild(el); }
	var dark = isDarkMode();
	if (dark === _lastDarkMode) return;
	_lastDarkMode = dark;
	var vars = dark
		? ':root{--soc-card-bg:#1e1e1e;--soc-border:#333;--soc-muted:#999;--soc-text:#e0e0e0;--soc-bar-track:#333}'
		: ':root{--soc-card-bg:#fff;--soc-border:#d0d0d0;--soc-muted:#666;--soc-text:#222;--soc-bar-track:#e0e0e0}';
	el.textContent = themeCSS + vars;
}

/* ── Existing Helpers ── */
var bandInfo = [
	{ name: '2G', accent: '#f59e0b', maxMbps: 688   },
	{ name: '5G', accent: '#3b82f6', maxMbps: 5765  },
	{ name: '6G', accent: '#22c55e', maxMbps: 11529 }
];


function fmtFreq(khz) { return (!khz || khz === 0) ? 'N/A' : (khz / 1000).toFixed(0) + ' MHz'; }
function fmtK(n) {
	if (!n || n === 0) return '0';
	if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
	if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
	return n.toString();
}

function calcTotalMem(regions) {
	var t = 0;
	(regions || []).forEach(function(r) {
		var m = (r.size || '').match(/(\d+)\s*(KiB|MiB|GiB)/i);
		if (m) { var s = parseInt(m[1]); var u = m[2][0].toUpperCase(); t += u === 'G' ? s*1048576 : u === 'M' ? s*1024 : s; }
	});
	return t >= 1024 ? (t/1024).toFixed(0)+' MiB' : t+' KiB';
}

function pleHealth(free) {
	if (typeof free !== 'number' || free < 0) return { text: 'N/A', color: '#888' };
	if (free >= 1000000) return { text: _('OK'), color: '#4caf50' };
	if (free >=  100000) return { text: _('WARN'), color: '#ff9800' };
	return { text: _('CRIT'), color: '#f44336' };
}

function formatPleCount(free) {
	if (typeof free !== 'number' || free < 0) return '—';
	if (free >= 1000000) return (free/1000000).toFixed(1) + 'M';
	if (free >= 1000)    return Math.round(free/1000) + 'K';
	return free + '';
}

function getBandStats(ti, b) {
	var c = Array.isArray(ti.station_counts) ? ti.station_counts : [];
	for (var i=0;i<c.length;i++) if (c[i].band===b) return c[i];
	return { band:b, count:0, tx_packets:0, tx_retries:0 };
}

var _prevBandStats = [null, null, null];

function getBandDelta(current, band) {
	var prev = _prevBandStats[band];
	_prevBandStats[band] = { tx_packets: current.tx_packets || 0, tx_retries: current.tx_retries || 0 };
	if (!prev) return { band: band, count: current.count || 0, tx_packets: 0, tx_retries: 0 };
	var dp = (current.tx_packets || 0) - prev.tx_packets;
	var dr = (current.tx_retries || 0) - prev.tx_retries;
	if (dp < 0) dp = current.tx_packets || 0;
	if (dr < 0) dr = current.tx_retries || 0;
	return { band: band, count: current.count || 0, tx_packets: dp, tx_retries: dr };
}

function getTxQueue(ti, b) {
	var q = Array.isArray(ti.tx_queues) ? ti.tx_queues : [];
	for (var i=0;i<q.length;i++) if (q[i].band===b) return q[i];
	return null;
}

function bandHealth(s) {
	if (!s || s.count===0) return { text:_('No clients'), color:'#888' };
	if (!s.tx_packets) return { text:_('Idle'), color:'#888' };
	var r = s.tx_retries/(s.tx_packets+s.tx_retries);
	return r>0.5 ? {text:_('Poor'),color:'#f44336'} : r>0.2 ? {text:_('Fair'),color:'#ff9800'} : {text:_('Good'),color:'#4caf50'};
}

function retryPct(s) {
	if (!s || !s.tx_packets) return '-';
	return (s.tx_retries/(s.tx_packets+s.tx_retries)*100).toFixed(1)+'%';
}

function getTxStatsBand(txs, band) {
	var bands = txs && Array.isArray(txs.bands) ? txs.bands : [];
	for (var i = 0; i < bands.length; i++) if (bands[i].band === band) return bands[i];
	return null;
}

function perColor(per) { return per > 15 ? '#f44336' : per > 5 ? '#ff9800' : '#4caf50'; }

function renderBandChip(band, txQ, stats, txs) {
	var info = bandInfo[band] || { name: _('Band %d').format(band), accent: '#888' };
	var id = 'band-'+band;
	var h = bandHealth(stats);
	var type = txQ ? txQ.type : '?';
	var rp = retryPct(stats);
	var rows = [
		E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px' }, [
			E('span', { 'class': 'soc-text', 'style': 'font-size:13px;font-weight:bold' }, info.name),
			E('span', { 'style': 'background:'+(type==='npu'?'#1565c0':'#666')+';color:#fff;padding:1px 6px;border-radius:3px;font-size:9px;font-weight:600' }, type.toUpperCase())
		]),
		E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;font-size:12px' }, [
			E('div', { 'id': id+'-health', 'style': 'display:flex;align-items:center;gap:4px' }, [
				E('span', { 'style': 'width:7px;height:7px;border-radius:50%;background:'+h.color+';display:inline-block' }),
				E('span', { 'style': 'color:'+h.color+';font-weight:500' }, h.text)
			]),
			E('span', { 'id': id+'-clients', 'class': 'soc-muted' }, _('%d clients').format(stats.count)),
			(stats.tx_packets > 0) ? E('span', { 'id': id+'-retries', 'class': 'soc-muted' }, rp) : E('span')
		])
	];
	rows.push(E('div', { 'id': id+'-txstats', 'style': 'display:flex;gap:10px;font-size:11px;margin-top:5px;padding-top:4px;border-top:1px solid var(--soc-border)' },
		(txs && txs.attempts > 0) ? [
			E('span', { 'class': 'soc-muted' }, _('Drop:')),
			E('span', { 'style': 'color:'+(txs.drops > 0 ? '#f44336' : '#4caf50') }, fmtK(txs.drops)),
			E('span', { 'style': 'color:'+perColor(txs.per) }, txs.per+'%')
		] : [ E('span', { 'class': 'soc-muted' }, _('Drop:') + ' -') ]
	));
	return E('div', { 'id': id, 'style': 'background:var(--soc-card-bg);border:1px solid var(--soc-border);border-left:2px solid '+info.accent+';border-radius:6px;padding:10px 12px' }, rows);
}

function updateBandChip(band, stats) {
	var id = 'band-'+band, h = bandHealth(stats);
	var el = document.getElementById(id+'-health');
	if (el) { el.innerHTML = ''; el.appendChild(E('span',{'style':'width:6px;height:6px;border-radius:50%;background:'+h.color+';display:inline-block'})); el.appendChild(E('span',{'style':'color:'+h.color+';font-weight:500;font-size:11px'},h.text)); }
	var cl = document.getElementById(id+'-clients'); if (cl) cl.textContent = _('%d clients').format(stats.count);
	var re = document.getElementById(id+'-retries'); if (re) re.textContent = retryPct(stats);
}

/* ── CPU Frequency State (used by CPU/NPU tachometer) ── */
function freqBarState(hw, min, max, pll, gov) {
	var pll_khz = (pll || 0) * 1000;
	// cpufreq sysfs missing (e.g. AN7581 broken DVFS) — fall back to PLL hardware read
	if (!hw && pll_khz > 0)
		return { freq: pll_khz, max: pll_khz, oc: false };
	var oc = gov==='performance' && pll>0 && pll_khz>max;
	return { freq: oc ? pll_khz : Math.min(hw,max), max: oc ? pll_khz : max, oc: oc };
}






/* ── PPE Panels ── */
function renderPpePanel(label, labelColor, stateLabel, stateClass, entries, total, showNew) {
	var rows = [
		E('tr', { 'class': 'tr cbi-section-table-titles' }, [
			E('th', { 'class': 'th', 'style': 'width:55px' }, _('Index')),
			E('th', { 'class': 'th', 'style': 'width:45px' }, _('State')),
			E('th', { 'class': 'th', 'style': 'width:65px' }, _('Type')),
			E('th', { 'class': 'th' }, _('Original'))
		].concat(showNew ? [ E('th', { 'class': 'th' }, _('Translated')) ] : []))
	];

	(entries || []).forEach(function(e) {
		rows.push(E('tr', { 'class': 'tr' }, [
			E('td', { 'class': 'td', 'style': 'font-size:11px;font-family:monospace' }, e.index||'-'),
			E('td', { 'class': 'td' }, E('span', { 'class': stateClass, 'style': 'font-size:10px' }, stateLabel)),
			E('td', { 'class': 'td', 'style': 'font-size:11px' }, (e.type||'').trim()),
			E('td', { 'class': 'td', 'style': 'font-size:11px;font-family:monospace;word-break:break-all' }, e.orig||'-')
		].concat(showNew ? [
			E('td', { 'class': 'td', 'style': 'font-size:11px;font-family:monospace;word-break:break-all' }, e.new_flow||'-')
		] : [])));
	});

	if (!entries || entries.length === 0) {
		rows.push(E('tr', { 'class': 'tr' }, [
			E('td', { 'class': 'td soc-muted', 'colspan': showNew ? '5' : '4', 'style': 'text-align:center;padding:12px' }, _('No entries'))
		]));
	}

	var countText = _('%d entries').format(total) + (total > 25 ? ' ' + _('(showing 25)') : '');
	return E('div', { 'style': 'flex:1;min-width:0' }, [
		E('div', { 'style': 'display:flex;align-items:baseline;gap:8px;margin-bottom:6px' }, [
			E('span', { 'style': 'font-weight:700;font-size:13px;color:'+labelColor }, label),
			E('span', { 'class': 'soc-muted', 'style': 'font-size:11px', 'id': 'ppe-count-'+(showNew?'bnd':'unb') }, countText)
		]),
		E('div', { 'style': 'overflow-x:auto' }, [
			E('table', { 'class': 'table', 'id': 'ppe-table-'+(showNew?'bnd':'unb'), 'style': 'font-size:11px' }, rows)
		])
	]);
}

function renderPpePanels(ppe) {
	var bnd = ppe.bnd || { total: 0, entries: [] };
	var unb = ppe.unb || { total: 0, entries: [] };
	return E('div', { 'style': 'display:flex;gap:16px;align-items:flex-start' }, [
		renderPpePanel(_('BND — Hardware Offloaded'), '#00c8ff', 'BND', 'label-success', bnd.entries, bnd.total, true),
		renderPpePanel(_('UNB — Pending / Learning'), '#4caf50', 'UNB', '', unb.entries, unb.total, false)
	]);
}

function updatePpePanels(ppe) {
	var bnd = ppe.bnd || { total: 0, entries: [] };
	var unb = ppe.unb || { total: 0, entries: [] };

	function refreshPanel(tableId, countId, entries, total, showNew, stateLabel, stateClass) {
		var el = document.getElementById(countId);
		if (el) el.textContent = _('%d entries').format(total) + (total > 25 ? ' ' + _('(showing 25)') : '');
		var tb = document.getElementById(tableId);
		if (!tb) return;
		while (tb.rows.length > 1) tb.deleteRow(1);
		if (!entries || entries.length === 0) {
			var row = tb.insertRow(-1); row.className = 'tr';
			var cell = row.insertCell(-1); cell.className = 'td soc-muted';
			cell.colSpan = showNew ? 5 : 4;
			cell.style.textAlign = 'center'; cell.style.padding = '12px';
			cell.textContent = _('No entries');
			return;
		}
		entries.forEach(function(e) {
			var row = tb.insertRow(-1); row.className = 'tr';
			var c1 = row.insertCell(-1); c1.className='td'; c1.style='font-size:11px;font-family:monospace'; c1.textContent=e.index||'-';
			var c2 = row.insertCell(-1); c2.className='td';
			var badge = document.createElement('span');
			if (stateClass) badge.className = stateClass;
			badge.style.fontSize = '10px';
			badge.textContent = stateLabel;
			c2.appendChild(badge);
			var c3 = row.insertCell(-1); c3.className='td'; c3.style='font-size:11px'; c3.textContent=(e.type||'').trim();
			var c4 = row.insertCell(-1); c4.className='td'; c4.style='font-size:11px;font-family:monospace;word-break:break-all'; c4.textContent=e.orig||'-';
			if (showNew) { var c5=row.insertCell(-1); c5.className='td'; c5.style='font-size:11px;font-family:monospace;word-break:break-all'; c5.textContent=e.new_flow||'-'; }
		});
	}

	refreshPanel('ppe-table-bnd', 'ppe-count-bnd', bnd.entries, bnd.total, true, 'BND', 'label-success');
	refreshPanel('ppe-table-unb', 'ppe-count-unb', unb.entries, unb.total, false, 'UNB', '');
}

/* ── PPE Terminal Panel ── */
function renderPpeFlowTable(entries, accent) {
	var headers = [_('Index'), _('State'), _('Type'), _('Original Flow'), _('New Flow'), _('Ethernet')];
	var rows = (entries || []).map(function(e) {
		var type = ((e.type || '') + (e.proto ? ' ' + e.proto : '')).trim() || '-';
		var typeColor = (e.type || '').indexOf('IPv6') >= 0 ? '#9c27b0' : '#999';
		var stateColor = (e.state === 'BND' || e.state === 'BIND') ? '#00c8ff' : '#ff9800';
		return E('tr', { 'class': 'ppe-flow-row' }, [
			E('td', { 'data-label': headers[0], 'style': 'color:#777' }, e.index || '????'),
			E('td', { 'data-label': headers[1], 'style': 'color:' + stateColor }, e.state || '-'),
			E('td', { 'data-label': headers[2], 'style': 'color:' + typeColor }, type),
			E('td', { 'class': 'ppe-flow-wide', 'data-label': headers[3], 'style': 'color:' + accent }, e.orig || '-'),
			E('td', { 'class': 'ppe-flow-wide', 'data-label': headers[4], 'style': 'color:var(--soc-muted)' }, e.new_flow || '-'),
			E('td', { 'class': 'ppe-flow-wide', 'data-label': headers[5], 'style': 'color:#999' }, e.eth || '-')
		]);
	});

	return E('div', { 'class': 'ppe-flow-table-wrap' }, [
		E('table', { 'class': 'ppe-flow-table' }, [
			E('colgroup', {}, [
				E('col', { 'style': 'width:7%' }),
				E('col', { 'style': 'width:7%' }),
				E('col', { 'style': 'width:10%' }),
				E('col', { 'style': 'width:28%' }),
				E('col', { 'style': 'width:28%' }),
				E('col', { 'style': 'width:20%' })
			]),
			E('thead', {}, [
				E('tr', {}, headers.map(function(header) { return E('th', {}, header); }))
			]),
			E('tbody', {}, rows)
		])
	]);
}

function renderPpeFlowSection(name, accent, stats, showIpCounts) {
	stats = stats || {};
	var total = stats.total || 0;
	var entries = Array.isArray(stats.entries) ? stats.entries : [];
	var summary = [
		E('span', { 'class': 'ppe-flow-kind', 'style': 'color:' + accent }, '\u25a0 ' + name),
		E('span', { 'class': 'ppe-flow-total' }, _('%d flows').format(total))
	];
	if (showIpCounts) summary.push(E('span', { 'class': 'ppe-flow-meta' }, '(v4:' + (stats.ipv4 || 0) + ' v6:' + (stats.ipv6 || 0) + ')'));

	var content = [E('div', { 'class': 'ppe-flow-summary' }, summary)];
	if (entries.length) {
		content.push(renderPpeFlowTable(entries, accent));
		if (total > entries.length) content.push(E('div', { 'class': 'ppe-flow-more' }, _('+%d more').format(total - entries.length)));
	} else {
		content.push(E('div', { 'class': 'ppe-flow-empty' }, _('no entries')));
	}

	return E('div', { 'class': 'ppe-flow-section' }, content);
}

function renderPpeTerminalBody(ppe) {
	ppe = ppe || {};
	return E('div', { 'class': 'ppe-flow-content' }, [
		E('div', { 'class': 'ppe-flow-summary' }, [
			E('span', { 'class': 'ppe-flow-kind', 'style': 'color:#00c8ff' }, _('PPE FLOW MONITOR')),
			E('span', { 'class': 'ppe-flow-meta' }, _('\u00b7 live refresh 5s'))
		]),
		renderPpeFlowSection('BND', '#00c8ff', ppe.bnd, true),
		renderPpeFlowSection('UNB', '#ff9800', ppe.unb, false),
		E('div', { 'class': 'ppe-flow-footer' }, _('Updated automatically every 5 seconds'))
	]);
}

function renderPpeTerminal(ppe, pauseButton) {
	var bar = E('div', { 'class': 'ppe-terminal-bar' }, [
		E('span', { 'class': 'ppe-terminal-dot' }),
		E('span', { 'class': 'ppe-terminal-title' }, _('PPE Flow Monitor')),
		pauseButton
	]);
	var body = E('div', { 'class': 'ppe-terminal-body', 'id': 'ppe-terminal-body' }, renderPpeTerminalBody(ppe));
	return E('div', { 'class': 'ppe-terminal' }, [ bar, body ]);
}

/* ── Compass Math ── */
function arcPt(cx, cy, r, deg) {
	var rad = deg * Math.PI / 180;
	return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arcPath(cx, cy, r, startDeg, endDeg) {
	var s = arcPt(cx, cy, r, startDeg);
	var e = arcPt(cx, cy, r, endDeg);
	var span = endDeg - startDeg;
	if (span < 0) span += 360;
	var large = span > 180 ? 1 : 0;
	return 'M '+s[0].toFixed(1)+' '+s[1].toFixed(1)+
	       ' A '+r+' '+r+' 0 '+large+' 1 '+
	       e[0].toFixed(1)+' '+e[1].toFixed(1);
}

function latencyColor(ms) {
	if (ms <= 60) return '#00cc44';
	if (ms <= 100) return '#f5a623';
	return '#d0021b';
}

/* ── Shared 270° Dial Helpers ── */
var DIAL_START = 135;
var DIAL_SWEEP = 270;
var DIAL_R     = 80;

function dialPoint(frac, r) {
	var deg = DIAL_START + DIAL_SWEEP * Math.max(0, Math.min(1, frac));
	var rad = deg * Math.PI / 180;
	return [150 + r * Math.cos(rad), 150 + r * Math.sin(rad)];
}

/**
 * Shared clockwise 270° gauge: threshold zone track, progress arc, scale ticks
 * and 0 / mid / max labels. All five dashboard dials use the same geometry so a
 * reading means the same thing on every card.
 */
function dialFrame(frac, color, zones, labels) {
	frac = Math.max(0, Math.min(1, isFinite(frac) ? frac : 0));
	var p = [];
	var full = arcPath(150, 150, DIAL_R, DIAL_START, DIAL_START + DIAL_SWEEP);
	p.push('<path d="'+full+'" fill="none" stroke="var(--soc-border)" stroke-width="9" opacity="0.35"/>');

	(zones || []).forEach(function(z) {
		if (z.to <= z.from) return;
		var a0 = DIAL_START + DIAL_SWEEP * Math.max(0, Math.min(1, z.from));
		var a1 = DIAL_START + DIAL_SWEEP * Math.max(0, Math.min(1, z.to));
		p.push('<path d="'+arcPath(150, 150, DIAL_R, a0, a1)+'" fill="none" stroke="'+z.color+
		       '" stroke-width="9" opacity="0.22" stroke-linecap="butt"/>');
	});

	if (frac > 0.001) {
		p.push('<path d="'+arcPath(150, 150, DIAL_R, DIAL_START, DIAL_START + DIAL_SWEEP * frac)+
		       '" fill="none" stroke="'+color+'" stroke-width="9" stroke-linecap="round"/>');
	}

	// 21 scale marks (every 5%, major at 0/25/50/75/100)
	var TICKS = 20;
	for (var i = 0; i <= TICKS; i++) {
		var t = i / TICKS;
		var major = (i % 5 === 0);
		var pt1 = dialPoint(t, major ? 87 : 90);
		var pt2 = dialPoint(t, 95);
		var lit = t <= frac + 0.0001;
		p.push('<line x1="'+pt1[0].toFixed(1)+'" y1="'+pt1[1].toFixed(1)+
		       '" x2="'+pt2[0].toFixed(1)+'" y2="'+pt2[1].toFixed(1)+
		       '" stroke="'+(lit ? color : 'var(--soc-border)')+
		       '" stroke-width="'+(major ? '1.7' : '1')+'" stroke-linecap="round" opacity="'+(lit ? '0.95' : '0.4')+'"/>');
	}

	(labels || []).forEach(function(l) {
		var pt = dialPoint(l.pct, 63);
		p.push('<text x="'+pt[0].toFixed(1)+'" y="'+(pt[1] + 3).toFixed(1)+
		       '" text-anchor="middle" fill="var(--soc-muted)" font-size="8" font-weight="600" font-family="monospace">'+
		       l.text+'</text>');
	});

	return p.join('');
}

/* ── Conflict Alerts ── */
/* The rpcd backend composes these alerts in English and interpolates the
 * measurement into the message, so neither the titles nor the sentences are
 * visible to LuCI's translation scanner, which reads literals passed to the
 * translation keyword and nothing else. The templates are therefore declared
 * here as literals and selected by the alert's stable id, which the backend
 * emits too; each message is the sentence without its measurement, since that
 * is the part that is the same on every router. withMeasurement() then puts
 * the backend's measurement back where the English original had it. An id this
 * table does not know is shown exactly as the backend sent it. */
var CONFLICT_ALERTS = {
	ghost_shaper: {
		title: _('Ghost Shaper Active'),
		message: _('NPU HW offload is bypassing CAKE SQM. Offloaded flows skip bufferbloat management — latency protection is inactive under load.')
	},
	physical_bottleneck: {
		title: _('Physical Bottleneck'),
		message: _('Hardware errors detected on WAN. Check WAN cable or transceiver. Latency stats may be misleading.')
	},
	npu_bypass_latency: {
		title: _('NPU Bypass Detected'),
		message: _('HW offload is enabled but ISP latency is high. Latency management may be skipped by hardware acceleration.')
	}
};

/* "…latency is high (157.99ms). Latency…" -> the measurement is re-inserted in
 * front of the first sentence break, where the English original had it. */
function withMeasurement(text, source) {
	var m = (source || '').match(/\(([^)]+)\)/);
	if (!m) return text;
	var cut = text.indexOf('。');
	if (cut === -1) cut = text.indexOf('.');
	if (cut === -1) return text;
	return text.substring(0, cut) + ' (' + m[1] + ')' + text.substring(cut);
}

function alertText(alert) {
	var known = CONFLICT_ALERTS[alert.id];
	return {
		title: known ? known.title : _(alert.title || ''),
		message: known ? withMeasurement(known.message, alert.message) : _(alert.message || '')
	};
}

function renderConflictAlerts(alertData) {
	var alerts = (alertData && Array.isArray(alertData.alerts)) ? alertData.alerts : [];
	if (!alerts.length) return E('div', { 'id': 'conflict-alerts' });
	var items = alerts.map(function(a) {
		var isErr = a.severity === 'error';
		var text = alertText(a);
		return E('div', { 'class': 'alert-item ' + (isErr ? 'alert-error' : 'alert-warning') }, [
			E('span', { 'class': 'alert-icon' }, isErr ? '\u26A0' : '\u26A1'),
			E('div', {}, [
				E('div', { 'class': 'alert-title' }, text.title),
				E('div', { 'class': 'alert-msg' }, text.message)
			])
		]);
	});
	return E('div', { 'id': 'conflict-alerts', 'class': 'alert-wrap' }, items);
}

/* ── HW Buffer Health (replaces SQM — NPU traffic bypasses qdisc entirely) ── */
function hwBufferState(fe, ppe, mode) {
	fe = fe || {}; ppe = ppe || {}; mode = mode || 'router';

	// PSE port drops: cumulative across all internal ports (0-9).
	// These include CDM/PPE internal paths that drop normally — not a reliable
	// congestion signal on their own. Track for display only.
	var ports = Array.isArray(fe.pse_ports) ? fe.pse_ports : [];
	var pseDrops = 0;
	ports.forEach(function(p) { pseDrops += (p.drops || 0); });

	// CDM HW-forwarding drops — frames the NPU forwarded that CDM couldn't accept.
	// More sensitive than GDM TX drops (which only fire at wire-level jam) and
	// directly reflects NPU path congestion.
	var cdmHwfDrops = ((fe.cdm1||{}).rx_hwf_drop||0) + ((fe.cdm2||{}).rx_hwf_drop||0);

	// Delta since last poll — null on first call (baseline only, no alarm)
	var pseDelta    = (_prevPseDrops    !== null && pseDrops    >= _prevPseDrops)    ? (pseDrops    - _prevPseDrops)    : 0;
	var cdmHwfDelta = (_prevCdmHwfDrops !== null && cdmHwfDrops >= _prevCdmHwfDrops) ? (cdmHwfDrops - _prevCdmHwfDrops) : 0;
	_prevPseDrops    = pseDrops;
	_prevCdmHwfDrops = cdmHwfDrops;

	// DROPPING on CDM HW-forwarding drops or very high PSE bursts (>200/poll).
	var activeDrop = cdmHwfDelta > 0 || pseDelta > 200;

	// PPE offload efficiency — BND/(BND+UNB). Shown in subtitle for info only.
	// LOW OFFLOAD state removed: low BND% when idle is expected, not a problem.
	var ppeBound = (ppe.bnd || {}).total || 0;
	var ppeUnb   = (ppe.unb || {}).total || 0;
	var ppeTotal = ppeBound + ppeUnb;
	var ppePct   = ppeTotal > 0 ? Math.round(ppeBound / ppeTotal * 100) : 0;

	var color = activeDrop ? '#f5a623' : '#00cc44';
	return {
		pseDrops: pseDrops, cdmHwfDrops: cdmHwfDrops, pseDelta: pseDelta, cdmHwfDelta: cdmHwfDelta,
		activeDrop: activeDrop,
		ppeBound: ppeBound, ppeTotal: ppeTotal, ppePct: ppePct,
		color: color, pulsing: activeDrop
	};
}

/* ── Compass SVG ── */
function compassState(bypass, hwBuf, jitter, wan, wifi, bridge, mode) {
	bypass = bypass || {}; hwBuf = hwBuf || {}; jitter = jitter || {};
	wan = wan || {}; wifi = wifi || {}; bridge = bridge || {};

	var npuActive = bypass.npu_active  === true;
	var hwEnabled = bypass.hw_offload_enabled === true;
	var cpuPct    = bypass.cpu_pct  || 0;
	var wanMbps   = bypass.wan_mbps || 0;

	// Latency — jitter daemon pings upstream and works in both router and AP mode
	var latMs = jitter.last_ping || 0;

	// Integrity / errors
	var errCount = 0;
	var rxErrDelta = 0;
	var txErrDelta = 0;
	var eastAlarm = false;
	var worstSignal = 0;  // dBm — 0 means no data; always negative when valid
	// wbDelta holds per-band signal data; stored in cs so both render paths share it.
	var wbDelta = [];
	if (mode === 'router') {
		// WAN error counters are lifetime totals since boot/link-up: a non-zero
		// value may be historical and is not by itself an alarm.  Only a rise
		// since the previous sample triggers the alarm.
		if (wan && (typeof wan.rx_errors === 'number' || typeof wan.tx_errors === 'number')) {
			var rxErr = wan.rx_errors || 0;
			var txErr = wan.tx_errors || 0;
			if (_prevWanRxErrors !== null && rxErr >= _prevWanRxErrors)
				rxErrDelta = rxErr - _prevWanRxErrors;
			if (_prevWanTxErrors !== null && txErr >= _prevWanTxErrors)
				txErrDelta = txErr - _prevWanTxErrors;
			_prevWanRxErrors = rxErr;
			_prevWanTxErrors = txErr;
			errCount = rxErrDelta + txErrDelta;
			eastAlarm = errCount > 0;
		}
	} else {
		// AP mode: use per-station RSSI from iw station dump (signal avg field).
		// min_signal = worst (lowest dBm) station on that band — most meaningful
		// for link integrity since one weak client degrades the whole band's airtime.
		(wifi.bands||[]).filter(function(b){ return (b.stations||0) > 0; }).forEach(function(b) {
			var sig = b.min_signal || 0;
			wbDelta.push({ band: b.band, stations: b.stations, signal: sig, avg_signal: b.avg_signal || 0 });
			if (sig !== 0 && (worstSignal === 0 || sig < worstSignal)) worstSignal = sig;
		});
		// Alarm thresholds: < -75 dBm = weak link, < -82 dBm = poor link
		eastAlarm = worstSignal !== 0 && worstSignal < -75;
	}

	var eastColor;
	if (mode === 'router') {
		eastColor = eastAlarm ? '#d0021b' : '#00cc44';
	} else {
		eastColor = worstSignal === 0 ? '#888'
		          : worstSignal < -82  ? '#d0021b'
		          : worstSignal < -75  ? '#f5a623'
		          :                      '#00cc44';
	}
	return {
		npuActive:npuActive, hwEnabled:hwEnabled, cpuPct:cpuPct, wanMbps:wanMbps,
		hwBuf:hwBuf, mode:mode,
		latMs:latMs, errCount:errCount, rxErrDelta:rxErrDelta, txErrDelta:txErrDelta,
		eastAlarm:eastAlarm,
		wbDelta:wbDelta, worstSignal:worstSignal,
		latColor:latencyColor(latMs),
		eastColor: eastColor
	};
}

/* ── WAN Latency Dial (replaces the old quadrant compass) ── */
function escSvg(s) {
	return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function buildLatencyTacho(cs, jitter) {
	jitter = jitter || {};
	var hasData = cs.latMs > 0;
	var latMs   = cs.latMs || 0;
	var latCol  = hasData ? cs.latColor : '#888';
	var frac    = hasData ? Math.min(1, latMs / 120) : 0;
	var p = [];

	p.push(dialFrame(frac, latCol, [
		{ from: 0,             to: 0.5,       color: '#00cc44' },
		{ from: 0.5,           to: 100 / 120, color: '#f5a623' },
		{ from: 100 / 120,     to: 1,         color: '#d0021b' }
	], [
		{ pct: 0,   text: '0' },
		{ pct: 0.5, text: '60' },
		{ pct: 1,   text: '120' }
	]));

	p.push('<text x="150" y="106" text-anchor="middle" fill="var(--soc-muted)" font-size="12" font-weight="700" font-family="monospace">'+_('WAN Latency')+'</text>');

	if (hasData) {
		p.push('<text x="150" y="140" text-anchor="middle" fill="'+latCol+'" font-weight="700" font-family="monospace">' +
		       '<tspan font-size="26">'+latMs.toFixed(1)+'</tspan><tspan font-size="10"> ms</tspan></text>');
	} else {
		p.push('<text x="150" y="140" text-anchor="middle" fill="var(--soc-muted)" font-size="22" font-weight="700" font-family="monospace">' +
		       (jitter.available === false ? 'N/A' : '---') + '</text>');
	}

	p.push('<text x="150" y="157" text-anchor="middle" fill="var(--soc-muted)" font-size="9.5" font-family="monospace">' +
	       _('Jitter') + ': ' + Number(jitter.jitter || 0).toFixed(1) + ' ms</text>');

	var statusText, statusCol;
	if (!hasData) {
		statusText = jitter.available === false ? 'N/A' : '---';
		statusCol  = '#888';
	} else if (latMs <= 60) {
		statusText = _('Good'); statusCol = '#00cc44';
	} else if (latMs <= 100) {
		statusText = _('Fair'); statusCol = '#f5a623';
	} else {
		statusText = _('Poor'); statusCol = '#d0021b';
	}
	p.push('<text x="150" y="174" text-anchor="middle" fill="'+statusCol+'" font-size="9.5" font-weight="700" font-family="monospace">'+statusText+'</text>');

	p.push('<text x="150" y="219" text-anchor="middle" fill="var(--soc-muted)" font-size="8.5" font-family="monospace">' +
	       escSvg(jitter.target || '223.5.5.5') + '</text>');
	return p.join('');
}

function buildLatencySVG(cs, jitter, ppe, ti) {
	var ring = _cnPpeRingStyle(ppe, ti);
	return '<svg viewBox="35 35 230 230" xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:326px;display:block;margin:0 auto">' +
	'<circle id="lat-glow" cx="150" cy="150" r="104" fill="none" stroke="'+ring.color+'" stroke-width="6" style="'+ring.style+'"/>' +
	'<circle cx="150" cy="150" r="102" style="fill:var(--soc-card-bg)" stroke="var(--soc-border)" stroke-width="1"/>' +
	'<g id="lat-tacho">'+buildLatencyTacho(cs, jitter)+'</g>' +
	'<circle cx="150" cy="150" r="109" fill="none" stroke="#222222" stroke-width="2.5"/>' +
	'</svg>';
}

function updateLatencySVG(cs, jitter, ppe, ti) {
	var glow = document.getElementById('lat-glow');
	if (glow) {
		var ring = _cnPpeRingStyle(ppe, ti);
		glow.setAttribute('stroke', ring.color);
		glow.setAttribute('style', ring.style);
	}
	var tg = document.getElementById('lat-tacho');
	if (tg) tg.innerHTML = buildLatencyTacho(cs, jitter);
}

/* ── CPU/NPU Load Dial ── */
function cpuLoadColor(pct) {
	if (pct > 85) return '#d0021b';
	if (pct > 60) return '#f5a623';
	return '#00cc44';
}

function buildCpuNpuTacho(cs, ppe, st, ti) {
	st = st || {};
	var cpuPct     = Math.max(0, Math.min(100, Math.round(cs.cpuPct || 0)));
	var ppeBound   = (ppe.bnd || {}).total || 0;
	var ppeUnb     = (ppe.unb || {}).total || 0;
	var ppeTotal   = ppeBound + ppeUnb;
	var offloadPct = ppeTotal > 0 ? Math.round(ppeBound / ppeTotal * 100)
	               : (cs.npuActive ? 100 : 0);

	// CPU frequency — same source as the existing freq bar
	var fs       = freqBarState(st.cpu_hw_freq, st.cpu_min_freq, st.cpu_max_freq, st.pll_freq_mhz, st.cpu_governor);
	var freqMhz  = Math.round(fs.freq / 1000);

	// Colours
	var npuStatusCol = cs.npuActive ? '#00c8ff' : (cs.hwEnabled ? '#888' : '#ff6b35');
	var npuStatus    = cs.npuActive ? _('HW ACCELERATED') : (cs.hwEnabled ? _('NPU IDLE') : _('CPU PATH'));
	var npuColor     = offloadPct > 60 ? '#00c8ff' : offloadPct > 30 ? '#f5a623' : '#888';
	var loadCol      = cpuLoadColor(cpuPct);

	var p = [];
	p.push(dialFrame(cpuPct / 100, loadCol, [
		{ from: 0,    to: 0.6,  color: '#00cc44' },
		{ from: 0.6,  to: 0.85, color: '#f5a623' },
		{ from: 0.85, to: 1,    color: '#d0021b' }
	], [
		{ pct: 0,   text: '0' },
		{ pct: 0.5, text: '50' },
		{ pct: 1,   text: '100' }
	]));

	p.push('<text x="150" y="106" text-anchor="middle" fill="var(--soc-muted)" font-size="12" font-weight="700" font-family="monospace">'+_('CPU Load')+'</text>');
	p.push('<text x="150" y="139" text-anchor="middle" fill="'+loadCol+'" font-weight="700" font-family="monospace">' +
	       '<tspan font-size="27">'+cpuPct+'</tspan><tspan font-size="13">%</tspan></text>');
	p.push('<text x="150" y="155" text-anchor="middle" fill="#00cc44" font-size="10" font-weight="700" font-family="monospace">' +
	       (freqMhz ? freqMhz + ' MHz' : 'N/A') + '</text>');
	p.push('<text x="150" y="171" text-anchor="middle" fill="'+npuStatusCol+'" font-size="9" font-weight="600" font-family="monospace">'+npuStatus+'</text>');
	p.push('<text x="150" y="187" text-anchor="middle" fill="'+npuColor+'" font-size="9" font-weight="700" font-family="monospace">' +
	       _('Offload') + ' ' + offloadPct + '%</text>');

	var pleFree = (ti && typeof ti.ple_free === 'number') ? ti.ple_free : -1;
	var pleH    = pleHealth(pleFree);
	var pleStr  = formatPleCount(pleFree);
	p.push('<text x="150" y="219" text-anchor="middle" fill="'+pleH.color+'" font-size="8.5" font-weight="600" font-family="monospace">' +
	       'PLE ' + pleStr + ' ● ' + pleH.text + '</text>');

	return p.join('');
}

function _cnPpeRingStyle(ppe, ti) {
	// PLE pool health overrides the BND-based cyan default when the WiFi TX buffer pool
	// drops toward zero — that's the precursor signal for mt7996 SER / TX wedge.
	var ple = (ti && typeof ti.ple_free === 'number') ? ti.ple_free : -1;
	if (ple >= 0 && ple < 100000) {
		return { style: 'filter:blur(6px);opacity:0.85', color: '#f44336' };
	}
	if (ple >= 0 && ple < 1000000) {
		return { style: 'filter:blur(5px);opacity:0.7',  color: '#ff9800' };
	}

	// Default: cyan-on-BND, invisible when no BND
	var bnd = (ppe && ppe.bnd) ? (ppe.bnd.total || 0) : 0;
	if (bnd === 0) return { style: 'opacity:0', color: '#00c8ff' };
	var intensity = Math.min(1, bnd / 100);
	var blur = (3 + intensity * 6).toFixed(1);
	var op   = (0.5 + intensity * 0.45).toFixed(2);
	return { style: 'filter:blur('+blur+'px);opacity:'+op, color: '#00c8ff' };
}

function buildCpuNpuCompassSVG(cs, ppe, st, ti) {
	// viewBox tightly wraps the tachometer (r=102 outer circle + glow headroom + silver ring)
	var ring = _cnPpeRingStyle(ppe, ti);
	return '<svg viewBox="35 35 230 230" xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:326px;display:block;margin:0 auto">' +
	// PPE/PLE-state ring rendered BEFORE outer circle so the circle fill covers the inward bleed
	'<circle id="cn-glow" cx="150" cy="150" r="104" fill="none" stroke="'+ring.color+'" stroke-width="6" style="'+ring.style+'"/>' +
	// Outer border — tight around the tachometer content
	'<circle cx="150" cy="150" r="102" style="fill:var(--soc-card-bg)" stroke="var(--soc-border)" stroke-width="1"/>' +
	'<g id="cn-tacho">'+buildCpuNpuTacho(cs, ppe, st, ti)+'</g>' +
	// Solid silver outer ring — sits outside the PPE/PLE glow ring
	'<circle cx="150" cy="150" r="109" fill="none" stroke="#222222" stroke-width="2.5"/>' +
	'</svg>';
}

function updateCpuNpuCompassSVG(cs, ppe, st, ti) {
	// Update PPE/PLE-state ring on the outer border
	var glow = document.getElementById('cn-glow');
	if (glow) {
		var ring = _cnPpeRingStyle(ppe, ti);
		glow.setAttribute('stroke', ring.color);
		glow.setAttribute('style', ring.style);
	}

	var tg = document.getElementById('cn-tacho');
	if (tg) tg.innerHTML = buildCpuNpuTacho(cs, ppe, st, ti);
}

/* ── WiFi Band Dials ── */
function _wifiPpeRingStyle(ws, ppe, bandIdx) {
	ws = ws || {};
	// No ring if this band has no connected clients
	if ((ws.stations || 0) === 0) return { style: 'opacity:0', color: '#888' };
	// Per-band BND count drives cyan; invisible when no BND flows for this band
	var bandBnd = (ppe && ppe.bnd && Array.isArray(ppe.bnd.band_bnd)) ? (ppe.bnd.band_bnd[bandIdx] || 0) : 0;
	if (bandBnd === 0) return { style: 'opacity:0', color: '#888' };
	// BND >= 1 for this band: cyan, brighter as count grows (saturates ~100 flows)
	var intensity = Math.min(1, bandBnd / 100);
	var blur = (3 + intensity * 6).toFixed(1);
	var op   = (0.5 + intensity * 0.45).toFixed(2);
	return { style: 'filter:blur('+blur+'px);opacity:'+op, color: '#00c8ff' };
}

function retryHealthColor(pct) {
	if (pct > 50) return '#f44336';
	if (pct > 20) return '#ff9800';
	return '#4caf50';
}

function buildWifiBandTacho(bandIdx, ws, qType, bndCount, unbCount) {
	ws = ws || {};
	var info     = bandInfo[bandIdx] || { name: _('Band %d').format(bandIdx), accent: '#888' };
	var accent   = info.accent;
	var stations = ws.stations || 0;
	var maxScale = info.maxMbps || 1000;
	var p = [];

	// Idle band: keep the dial frame and capacity scale, but no live readings.
	if (stations === 0) {
		p.push(dialFrame(0, accent, [
			{ from: 0, to: 1, color: accent }
		], [
			{ pct: 0,   text: '0' },
			{ pct: 0.5, text: String(Math.round(maxScale / 2)) },
			{ pct: 1,   text: String(Math.round(maxScale)) }
		]));
		p.push('<text x="150" y="105" text-anchor="middle" fill="'+accent+'" font-size="14" font-weight="700" font-family="monospace">'+info.name.toUpperCase()+'</text>');
		p.push('<text x="150" y="139" text-anchor="middle" fill="var(--soc-muted)" font-weight="700" font-family="monospace">' +
		       '<tspan font-size="24">—</tspan><tspan font-size="9"> Mbps</tspan></text>');
		p.push('<text x="150" y="158" text-anchor="middle" fill="#888" font-size="11" font-weight="600" font-family="monospace">'+_('NO CLIENTS')+'</text>');
		p.push('<text x="150" y="180" text-anchor="middle" fill="var(--soc-muted)" font-size="8.5" font-weight="600" font-family="monospace">' +
		       _('MAX') + ' ' + Math.round(maxScale) + ' Mbps</text>');
		p.push('<text x="150" y="219" text-anchor="middle" fill="var(--soc-muted)" font-size="8.5" font-family="monospace">' +
		       'BND ' + (bndCount || 0) + ' · UNB ' + (unbCount || 0) + '</text>');
		return p.join('');
	}

	var retryVal = ws.retry_pct || 0;
	// Effective throughput: link capacity × success rate (1 − retry fraction)
	// Uses avg_exp_throughput since MT7996 HW TX path bypasses all kernel byte counters
	var mbps    = (ws.avg_exp_throughput || 0) * (100 - retryVal) / 100;
	var frac    = maxScale > 0 ? Math.min(1, Math.max(0, mbps / maxScale)) : 0;
	var rCol    = retryHealthColor(retryVal);
	var signal  = ws.avg_signal || 0;

	p.push(dialFrame(frac, accent, [
		{ from: 0, to: 1, color: accent }
	], [
		{ pct: 0,   text: '0' },
		{ pct: 0.5, text: String(Math.round(maxScale / 2)) },
		{ pct: 1,   text: String(Math.round(maxScale)) }
	]));

	p.push('<text x="150" y="105" text-anchor="middle" fill="'+accent+'" font-size="14" font-weight="700" font-family="monospace">'+info.name.toUpperCase()+'</text>');

	var mbpsLabel = mbps <= 0 ? '0' : (mbps >= 100 ? String(Math.round(mbps)) : mbps.toFixed(1));
	p.push('<text x="150" y="136" text-anchor="middle" fill="'+accent+'" font-weight="700" font-family="monospace">' +
	       '<tspan font-size="24">'+mbpsLabel+'</tspan><tspan font-size="9"> Mbps</tspan></text>');
	p.push('<text x="150" y="149" text-anchor="middle" fill="var(--soc-muted)" font-size="8" font-weight="600" font-family="monospace">' +
	       _('Effective rate') + ' · ' + _('MAX') + ' ' + Math.round(maxScale) + '</text>');

	// Retry rate as a horizontal bar with health thresholds (>20% amber, >50% red)
	p.push('<text x="150" y="163" text-anchor="middle" fill="'+rCol+'" font-size="8.5" font-weight="700" font-family="monospace">' +
	       _('Retry rate') + ': ' + retryVal.toFixed(1) + '%</text>');
	var barX = 104, barY = 167, barW = 92;
	var retryW = barW * Math.min(100, Math.max(0, retryVal)) / 100;
	p.push('<rect x="'+barX+'" y="'+barY+'" width="'+barW+'" height="7" rx="3.5" fill="var(--soc-bar-track)"/>');
	if (retryW > 0)
		p.push('<rect x="'+barX+'" y="'+barY+'" width="'+retryW.toFixed(1)+'" height="7" rx="3.5" fill="'+rCol+'"/>');

	var stats = _('%d clients').format(stations);
	if (signal !== 0) stats += ' · ' + signal + ' dBm';
	p.push('<text x="150" y="189" text-anchor="middle" fill="var(--soc-muted)" font-size="8.5" font-weight="600" font-family="monospace">'+stats+'</text>');
	p.push('<text x="150" y="219" text-anchor="middle" fill="var(--soc-muted)" font-size="8.5" font-family="monospace">' +
	       'BND ' + (bndCount || 0) + ' · UNB ' + (unbCount || 0) + '</text>');

	return p.join('');
}

function buildWifiBandSVG(bandIdx, ws, qType, ppe) {
	var idx      = bandIdx;
	var ring     = _wifiPpeRingStyle(ws, ppe, bandIdx);
	var bndCount = (ppe && ppe.bnd && Array.isArray(ppe.bnd.band_bnd)) ? (ppe.bnd.band_bnd[bandIdx] || 0) : 0;
	var unbCount = (ppe && ppe.unb && Array.isArray(ppe.unb.band_unb)) ? (ppe.unb.band_unb[bandIdx] || 0) : 0;
	return '<svg viewBox="35 35 230 230" xmlns="http://www.w3.org/2000/svg" overflow="hidden" style="width:100%;max-width:326px;display:block;margin:0 auto">' +
	'<circle id="wifi-glow-'+idx+'" cx="150" cy="150" r="104" fill="none" stroke="'+ring.color+'" stroke-width="6" style="'+ring.style+'"/>' +
	'<circle cx="150" cy="150" r="102" style="fill:var(--soc-card-bg)" stroke="var(--soc-border)" stroke-width="1"/>' +
	'<g id="wifi-tacho-'+idx+'">'+buildWifiBandTacho(bandIdx, ws, qType, bndCount, unbCount)+'</g>' +
	'<circle cx="150" cy="150" r="109" fill="none" stroke="#222222" stroke-width="2.5"/>' +
	'</svg>';
}

function updateWifiBandSVG(bandIdx, ws, qType, ppe) {
	var glowEl = document.getElementById('wifi-glow-'+bandIdx);
	if (glowEl) {
		var ring = _wifiPpeRingStyle(ws, ppe, bandIdx);
		glowEl.setAttribute('stroke', ring.color);
		glowEl.setAttribute('style', ring.style);
	}
	var tg       = document.getElementById('wifi-tacho-'+bandIdx);
	var bndCount = (ppe && ppe.bnd && Array.isArray(ppe.bnd.band_bnd)) ? (ppe.bnd.band_bnd[bandIdx] || 0) : 0;
	var unbCount = (ppe && ppe.unb && Array.isArray(ppe.unb.band_unb)) ? (ppe.unb.band_unb[bandIdx] || 0) : 0;
	if (tg) tg.innerHTML = buildWifiBandTacho(bandIdx, ws, qType, bndCount, unbCount);
}

// Returns Wi-Fi gauges in 2G, 5G, 6G order for direct inclusion in compass-wrap.
function buildWifiTachoElements(wifi, ti, st, ppe) {
	var bands = (wifi && Array.isArray(wifi.bands)) ? wifi.bands : [];
	var fallbackType = (st && st.npu_loaded) ? 'npu' : 'dma';
	var elems = [];
	// 2G → 5G → 6G (band index 0 → 1 → 2)
	for (var b = 0; b < 3; b++) {
		var ws = null;
		for (var j = 0; j < bands.length; j++) if (bands[j].band === b) { ws = bands[j]; break; }
		var txQ = getTxQueue(ti, b) || { type: fallbackType };
		var svgWrap = E('div', { 'id': 'wifi-svg-wrap-'+b, 'class': 'compass-gauge-wrap' });
		svgWrap.innerHTML = buildWifiBandSVG(b, ws, txQ.type, ppe);
		elems.push(svgWrap);
	}
	return elems;
}

/* ── Ethernet Port Horizontal Bar Gauges ── */
function _ethLabel(iface) {
	var m = { wan:'WAN', lan1:'LAN 1', lan2:'LAN 2', lan3:'LAN 3', lan4:'LAN 4' };
	return m[iface] || iface.toUpperCase();
}
function _ethSpeed(speed) {
	if (!speed || speed <= 0) return _('NO LINK');
	if (speed >= 10000) return '10G';
	if (speed >= 5000)  return '5G';
	if (speed >= 2500)  return '2.5G';
	if (speed >= 1000)  return '1G';
	if (speed >= 100)   return '100M';
	return speed + 'M';
}
function _ethFmt(mbps) {
	if (mbps >= 100) return mbps.toFixed(0);
	if (mbps >= 10)  return mbps.toFixed(1);
	return mbps.toFixed(2);
}

function buildEthPortSVG(port, txMbps, rxMbps, ppe) {
	var iface    = port.iface || '';
	var isWan    = (iface === 'wan');
	var up       = !!port.up;
	var maxSc    = _maxEthMbps[iface] || 100;
	var barW     = 140;
	var txPct    = up ? Math.min(1, txMbps / maxSc) : 0;
	var rxPct    = up ? Math.min(1, rxMbps / maxSc) : 0;
	var txW      = (txPct * barW).toFixed(1);
	var rxW      = (rxPct * barW).toFixed(1);
	var txVal    = up ? _ethFmt(txMbps) : '--';
	var rxVal    = up ? _ethFmt(rxMbps) : '--';
	var label    = _ethLabel(iface);
	var spLbl    = _ethSpeed(up ? (port.speed || 0) : 0);
	var portClr  = up ? (isWan ? '#00ffff' : '#00ff00') : '#555';
	var dimOp    = up ? '1' : '0.4';
	// Footer: WAN shows wired BND (total minus per-band WiFi BND); LAN ports show per-port BND from bridge FDB match
	var footerTxt, footerClr;
	if (isWan) {
		if (up) {
			var bndTotal  = (ppe && ppe.bnd) ? (ppe.bnd.total || 0) : 0;
			var bandBnd   = (ppe && ppe.bnd && ppe.bnd.band_bnd) ? ppe.bnd.band_bnd : [0,0,0];
			var wifiBnd   = (bandBnd[0]||0) + (bandBnd[1]||0) + (bandBnd[2]||0);
			var wiredBnd  = Math.max(0, bndTotal - wifiBnd);
			var unbTotal  = (ppe && ppe.unb) ? (ppe.unb.total || 0) : 0;
			var bandUnb   = (ppe && ppe.unb && ppe.unb.band_unb) ? ppe.unb.band_unb : [0,0,0];
			var wifiUnb   = (bandUnb[0]||0) + (bandUnb[1]||0) + (bandUnb[2]||0);
			var wiredUnb  = Math.max(0, unbTotal - wifiUnb);
			footerTxt = 'BND: ' + wiredBnd + '  UNB: ' + wiredUnb;
			footerClr = '#00c8ff';
		} else {
			footerTxt = '';
			footerClr = '#555';
		}
	} else {
		var portIdx  = {lan1:0, lan2:1, lan3:2, lan4:3}[iface];
		var bndPort  = (ppe && ppe.bnd && ppe.bnd.port_bnd) ? (ppe.bnd.port_bnd[portIdx] || 0) : 0;
		footerTxt = 'BND: ' + bndPort;
		footerClr = bndPort > 0 ? '#00c8ff' : '#555';
	}

	return '<svg viewBox="0 0 240 90" xmlns="http://www.w3.org/2000/svg" style="width:100%;display:block">' +
	'<rect x="1" y="1" width="238" height="88" rx="6" fill="none" stroke="#222222" stroke-width="2.5"/>' +
	'<rect x="3" y="3" width="234" height="84" rx="5" fill="var(--soc-card-bg)" stroke="var(--soc-border)" stroke-width="1"/>' +
	'<text x="16" y="16" fill="'+portClr+'" font-size="12" font-weight="700" font-family="monospace">'+label+'</text>' +
	'<text x="234" y="16" text-anchor="end" fill="'+portClr+'" font-size="10" font-family="monospace">'+spLbl+'</text>' +
	'<line x1="12" y1="21" x2="229" y2="21" stroke="#333" stroke-width="0.5"/>' +
	'<text x="12" y="35" fill="#00c8ff" font-size="9" font-family="monospace" letter-spacing="0" opacity="'+dimOp+'">TX</text>' +
	'<rect x="30" y="26" width="'+barW+'" height="13" rx="3" fill="#1e1e1e" opacity="'+dimOp+'"/>' +
	(txPct > 0 ? '<rect x="30" y="26" width="'+txW+'" height="13" rx="3" fill="#00c8ff" opacity="'+dimOp+'"/>' : '') +
	'<text x="218" y="35" text-anchor="end" fill="var(--soc-text)" font-size="10" font-weight="700" font-family="monospace" opacity="'+dimOp+'">'+txVal+'</text>' +
	'<text x="234" y="35" text-anchor="end" fill="var(--soc-muted)" font-size="7" font-family="monospace" opacity="'+dimOp+'">Mb</text>' +
	'<text x="12" y="59" fill="#ff6b35" font-size="9" font-family="monospace" letter-spacing="0" opacity="'+dimOp+'">RX</text>' +
	'<rect x="30" y="50" width="'+barW+'" height="13" rx="3" fill="#1e1e1e" opacity="'+dimOp+'"/>' +
	(rxPct > 0 ? '<rect x="30" y="50" width="'+rxW+'" height="13" rx="3" fill="#ff6b35" opacity="'+dimOp+'"/>' : '') +
	'<text x="218" y="59" text-anchor="end" fill="var(--soc-text)" font-size="10" font-weight="700" font-family="monospace" opacity="'+dimOp+'">'+rxVal+'</text>' +
	'<text x="234" y="59" text-anchor="end" fill="var(--soc-muted)" font-size="7" font-family="monospace" opacity="'+dimOp+'">Mb</text>' +
	'<text x="120" y="80" text-anchor="middle" fill="'+footerClr+'" font-size="7.5" font-family="monospace">'+footerTxt+'</text>' +
	'</svg>';
}

function updateEthPortSVG(port, txMbps, rxMbps, ppe) {
	var wrap = document.getElementById('eth-port-svg-' + port.iface);
	if (wrap) wrap.innerHTML = buildEthPortSVG(port, txMbps, rxMbps, ppe);
}

function buildEthGaugeRow(ethPorts, ppe) {
	var wrap = E('div', { 'class': 'eth-gauge-wrap', 'id': 'eth-gauge-wrap' });
	ethPorts.forEach(function(p) {
		var div = E('div', { 'id': 'eth-port-svg-' + p.iface, 'style': 'flex:1;min-width:140px' });
		div.innerHTML = buildEthPortSVG(p, 0, 0, ppe);
		wrap.appendChild(div);
	});
	return wrap;
}

/* ── Compass Data Cards ── */
function wanErrorSub(cs, wan) {
	wan = wan || {};
	var total = (wan.rx_errors || 0) + (wan.tx_errors || 0);
	return _('RX errors')+' Δ: '+cs.rxErrDelta+'  '+_('TX errors')+' Δ: '+cs.txErrDelta+'  '+_('Cumulative')+': '+total;
}

function renderCompassCards(cs, bypass, jitter, wan, wifi, bridge, mode) {
	bypass=bypass||{}; jitter=jitter||{}; wan=wan||{}; wifi=wifi||{};

	// North card: NPU Path
	bridge = bridge || {};
	var rawBridgeDrops = bridge.tx_dropped || 0;
	var bridgeDelta = (_prevBridgeDrops !== null && rawBridgeDrops >= _prevBridgeDrops) ? (rawBridgeDrops - _prevBridgeDrops) : 0;
	_prevBridgeDrops = rawBridgeDrops;
	var northVal   = cs.npuActive ? _('ACTIVE') : (cs.hwEnabled ? _('IDLE') : _('CPU PATH'));
	var northColor = cs.npuActive ? '#00c8ff' : (cs.hwEnabled ? '#888' : '#ff6b35');
	var northSub   = mode === 'ap'
		? 'CPU: '+cs.cpuPct+'%  |  '+_('Bridge drops Δ')+': '+bridgeDelta
		: 'CPU: '+cs.cpuPct+'%  |  WAN: '+cs.wanMbps+' Mbps';

	// East card: Integrity
	var eastVal, eastSub;
	if (mode === 'router') {
		eastVal = cs.eastAlarm ? cs.errCount+' '+_('ERROR')+(cs.errCount>1?'S':'') : _('CLEAN');
		eastSub = wanErrorSub(cs, wan);
	} else {
		var ws = cs.worstSignal;
		eastVal = cs.wbDelta.length === 0 ? _('NO CLIENTS')
		        : ws === 0               ? _('NO DATA')
		        : ws < -82               ? _('POOR')
		        : ws < -75               ? _('WEAK')
		        :                          _('CLEAN');
		var bnames = ['2.4G','5G','6G'];
		eastSub = cs.wbDelta.length > 0
			? _('Signal')+': '+cs.wbDelta.map(function(b){ return (bnames[b.band]||('B'+b.band))+': '+b.signal+' dBm'; }).join('  |  ')
			: _('No connected clients');
	}
	var eastColor = cs.eastColor;

	// South card: HW Buffer Health
	var hb = cs.hwBuf || {};
	var southVal   = hb.activeDrop ? _('DROPPING') : _('HEALTHY');
	var southColor = hb.color || '#00cc44';
	var southSub   = 'PSE Δ: '+hb.pseDelta+' CDM Δ: '+hb.cdmHwfDelta+' | PPE: '+hb.ppePct+'% BND ('+hb.ppeBound+'/'+hb.ppeTotal+')';

	// West card: Latency
	var latVal   = cs.latMs > 0 ? cs.latMs.toFixed(1)+'ms' : (jitter.available===false ? 'N/A' : '---');
	var latColor = cs.latColor;
	var latSub   = _('Jitter')+': '+(jitter.jitter||0).toFixed(1)+'ms  |  '+(jitter.samples||0)+' '+_('samples')+'  |  '+_('Ping')+': '+(jitter.target||'223.5.5.5')+' ✏';

	function card(title, val, color, sub) {
		return E('div', { 'class': 'compass-card', 'style': '--compass-card-accent:'+color }, [
			E('div', { 'class': 'compass-card-title' }, title),
			E('div', { 'class': 'compass-card-value', 'style': 'color:'+color }, val),
			E('div', { 'class': 'compass-card-sub' }, sub)
		]);
	}

	return E('div', { 'class': 'compass-cards', 'id': 'compass-cards' }, [
		card(_('NPU Path'),    northVal, northColor, northSub),
		card(_('Integrity'),   eastVal,  eastColor,  eastSub),
		card(_('Latency'),     latVal,   latColor,   latSub),
		card(_('HW Buffer'),   southVal, southColor, southSub)
	]);
}

function updateCompassCards(cs, bypass, jitter, wan, wifi, bridge, mode) {
	var cards = document.getElementById('compass-cards');
	if (!cards) return;
	var divs = cards.querySelectorAll('.compass-card');
	if (divs.length < 4) return;

	bypass=bypass||{}; jitter=jitter||{}; wan=wan||{}; wifi=wifi||{}; bridge=bridge||{};

	function setCard(div, val, color, sub) {
		var v = div.querySelector('.compass-card-value');
		var s = div.querySelector('.compass-card-sub');
		div.style.setProperty('--compass-card-accent', color);
		if (v) { v.textContent=val; v.style.color=color; }
		if (s) s.textContent=sub;
	}

	var rawBridgeDrops2 = bridge.tx_dropped || 0;
	var bridgeDelta2 = (_prevBridgeDrops !== null && rawBridgeDrops2 >= _prevBridgeDrops) ? (rawBridgeDrops2 - _prevBridgeDrops) : 0;
	_prevBridgeDrops = rawBridgeDrops2;

	setCard(divs[0], cs.npuActive?_('ACTIVE'):(cs.hwEnabled?_('IDLE'):_('CPU PATH')),
		cs.npuActive?'#00c8ff':(cs.hwEnabled?'#888':'#ff6b35'),
		mode==='ap'
			?'CPU: '+cs.cpuPct+'%  |  '+_('Bridge drops Δ')+': '+bridgeDelta2
			:'CPU: '+cs.cpuPct+'%  |  WAN: '+cs.wanMbps+' Mbps');

	if (mode === 'router') {
		setCard(divs[1], cs.eastAlarm?cs.errCount+' '+_('ERROR')+(cs.errCount>1?'S':''):_('CLEAN'),
			cs.eastColor,
			wanErrorSub(cs, wan));
	} else {
		var ws2 = cs.worstSignal;
		var bnames2 = ['2.4G','5G','6G'];
		setCard(divs[1],
			cs.wbDelta.length === 0 ? _('NO CLIENTS')
			: ws2 === 0             ? _('NO DATA')
			: ws2 < -82             ? _('POOR')
			: ws2 < -75             ? _('WEAK')
			:                         _('CLEAN'),
			cs.eastColor,
			cs.wbDelta.length > 0
				? _('Signal')+': '+cs.wbDelta.map(function(b){ return (bnames2[b.band]||('B'+b.band))+': '+b.signal+' dBm'; }).join('  |  ')
				: _('No connected clients'));
	}

	var latVal = cs.latMs > 0 ? cs.latMs.toFixed(1)+'ms' : (jitter.available===false?'N/A':'---');
	var latTarget = jitter.target||'223.5.5.5';
	setCard(divs[2], latVal, cs.latColor,
		_('Jitter')+': '+(jitter.jitter||0).toFixed(1)+'ms  |  '+(jitter.samples||0)+' '+_('samples')+'  |  '+_('Ping')+': '+latTarget+' ✏');
	var latSub = divs[2] && divs[2].querySelector('.compass-card-sub');
	if (latSub) {
		latSub.style.cursor = 'pointer';
		latSub.title = _('Click to change ping target');
		latSub.onclick = function() {
			var newTarget = window.prompt(_('Ping target IP:'), latTarget);
			if (newTarget && newTarget !== latTarget) {
				callSetPingTarget(newTarget).then(function(res) {
					if (res && res.success) {
						window.alert(_('Ping target changed to: ') + res.target);
					} else {
						window.alert(_('Failed to set ping target'));
					}
				}).catch(function(err) {
					window.alert(_('Error: ') + err);
				});
			}
		};
	}

	var hb = cs.hwBuf || {};
	setCard(divs[3],
		hb.activeDrop?_('DROPPING'):_('HEALTHY'),
		hb.color||'#00cc44',
		'PSE Δ: '+hb.pseDelta+' CDM Δ: '+hb.cdmHwfDelta+' | PPE: '+hb.ppePct+'% BND ('+hb.ppeBound+'/'+hb.ppeTotal+')');

	// Update card titles (translations may not be ready during initial render)
	var titleEl;
	titleEl = divs[0].querySelector('.compass-card-title');
	if (titleEl) titleEl.textContent = _('NPU Path');
	titleEl = divs[1].querySelector('.compass-card-title');
	if (titleEl) titleEl.textContent = _('Integrity');
	titleEl = divs[2].querySelector('.compass-card-title');
	if (titleEl) titleEl.textContent = _('Latency');
	titleEl = divs[3].querySelector('.compass-card-title');
	if (titleEl) titleEl.textContent = _('HW Buffer');
}

/* ── Mode And Acceleration Status Cards ── */
function getModeReasonText(reason) {
	var reasonMap = {
		dhcp_disabled: _('DHCP disabled in UCI'),
		no_wan: _('No WAN IP detected'),
		local_gateway: _('Local gateway detected')
	};
	return reasonMap[reason] || '';
}

function modeStatusData(dm, apo, flo, vo, ppo) {
	dm = dm || {}; apo = apo || {}; flo = flo || {}; vo = vo || {}; ppo = ppo || {};
	var mode = dm.mode || '';
	var reason = getModeReasonText(dm.reason || '');
	var detected = mode ? _('Auto-detected') + (reason ? ' — ' + reason : '') : _('MODE detecting...');
	// rpcd returns 1/0 for these sysctl and UCI-backed switches.
	function isEnabled(value) { return value === true || value === 1 || value === '1'; }

	function accelerationCard(id, title, enabled) {
		return {
			id: id,
			title: title,
			value: enabled ? _('Enabled') : _('Disabled'),
			sub: '',
			color: enabled ? '#00cc44' : '#6b7280',
			cls: 'acceleration-card ' + (enabled ? 'accel-on' : 'accel-off')
		};
	}

	return [
		{
			id: 'mode-status-mode',
			title: _('Operating Mode'),
			value: mode === 'ap' ? _('AP MODE') : mode === 'router' ? _('ROUTER MODE') : _('DETECTING'),
			sub: detected,
			color: mode === 'ap' ? '#00c8ff' : mode === 'router' ? '#00cc44' : '#b45309',
			cls: mode === 'ap' ? 'mode-ap' : mode === 'router' ? 'mode-router' : 'mode-detecting'
		},
		accelerationCard('mode-status-ap', _('AP Mode Acceleration'), isEnabled(apo.enabled)),
		accelerationCard('mode-status-flow', _('HW Flow Offload'), isEnabled(flo.enabled)),
		accelerationCard('mode-status-vlan', _('VLAN Offload'), isEnabled(vo.enabled)),
		accelerationCard('mode-status-pppoe', _('PPPoE Offload'), isEnabled(ppo.enabled))
	];
}

function renderModeStatusCards(dm, apo, flo, vo, ppo) {
	var cards = modeStatusData(dm, apo, flo, vo, ppo).map(function(card) {
		var children = [
			E('div', { 'class': 'compass-card-title' }, card.title),
			E('div', { 'class': 'compass-card-value', 'style': 'color:' + card.color }, card.value)
		];
		if (card.sub) children.push(E('div', { 'class': 'compass-card-sub' }, card.sub));
		return E('div', { 'id': card.id, 'class': 'mode-status-card ' + card.cls }, children);
	});
	return E('div', { 'class': 'mode-status-grid', 'id': 'mode-status-grid' }, cards);
}

function updateModeStatusCards(dm, apo, flo, vo, ppo) {
	modeStatusData(dm, apo, flo, vo, ppo).forEach(function(card) {
		var el = document.getElementById(card.id);
		if (!el) return;
		el.className = 'mode-status-card ' + card.cls;
		var value = el.querySelector('.compass-card-value');
		var sub = el.querySelector('.compass-card-sub');
		if (value) { value.textContent = card.value; value.style.color = card.color; }
		if (sub) sub.textContent = card.sub;
	});
}

/* ── Main View ── */
return view.extend({
	load: function() {
		// Progressive rendering: don't block on RPC calls, let the page render immediately
		return Promise.resolve([]);
	},

	render: function(data) {
		data = data || [];
		injectCSS();
		var st=data[0]||{}, ppe=data[1]||{}, ti=data[2]||{}, fe=data[3]||{};
		var vo=data[4]||{}, txs=data[5]||{}, dm=data[6]||{};
		var bypass=data[7]||{}, wan=data[8]||{};
		var jitter=data[9]||{}, alertData=data[10]||{};
		var wifi=data[11]||{}, bridge=data[12]||{};
		var flo=data[13]||{}, ppo=data[14]||{}, apo=data[15]||{};
		var eth=data[16]||{};
		var memR = Array.isArray(st.memory_regions) ? st.memory_regions : [];
		var mode = dm.mode || 'router';
		var ppeTablePaused = false;
		var latestPpe = ppe;

		function updatePpeTerminal(ppeSnapshot) {
			var body = document.getElementById('ppe-terminal-body');
			if (!body) return;
			body.innerHTML = '';
			body.appendChild(renderPpeTerminalBody(ppeSnapshot));
		}

		var ppePauseButton = E('button', {
			'type': 'button',
			'class': 'cbi-button cbi-button-neutral ppe-pause-button',
			'title': _('Pause'),
			'aria-pressed': 'false',
			'click': function(ev) {
				ppeTablePaused = !ppeTablePaused;
				var label = ppeTablePaused ? _('Resume') : _('Pause');
				ev.currentTarget.textContent = label;
				ev.currentTarget.title = label;
				ev.currentTarget.setAttribute('aria-pressed', ppeTablePaused ? 'true' : 'false');
				ev.currentTarget.className = 'cbi-button ' +
					(ppeTablePaused ? 'cbi-button-action' : 'cbi-button-neutral') +
					' ppe-pause-button';
				if (!ppeTablePaused) updatePpeTerminal(latestPpe);
			}
		}, _('Pause'));

		var hwBuf = hwBufferState(fe, ppe, mode);
		var cs = compassState(bypass, hwBuf, jitter, wan, wifi, bridge, mode);

		// WAN latency dial (latency fill updated in place via innerHTML on poll)
		var latencySvgWrap = E('div', { 'class': 'compass-svg-wrap compass-gauge-wrap', 'id': 'latency-svg-wrap' });
		latencySvgWrap.innerHTML = buildLatencySVG(cs, jitter, ppe, ti);

		var cnWrap = E('div', { 'id': 'cpu-npu-svg-wrap', 'class': 'compass-gauge-wrap' });
		cnWrap.innerHTML = buildCpuNpuCompassSVG(cs, ppe, st, ti);

		var view = E('div',{'class':'cbi-map flowsense-dashboard'},[

			// Conflict alerts
			renderConflictAlerts(alertData),

			// Offload Monitor
			E('div',{'class':'cbi-section'},[
				// Gauges: CPU/NPU load dial, WAN latency dial, WiFi band dials, summary cards
				E('div', { 'class': 'compass-wrap' }, [
					cnWrap,
					latencySvgWrap
				].concat(buildWifiTachoElements(wifi, ti, st, ppe))),
				renderCompassCards(cs, bypass, jitter, wan, wifi, bridge, mode),
				// Ethernet port gauges row
				buildEthGaugeRow((eth && Array.isArray(eth.ports)) ? eth.ports : [], ppe),
				renderModeStatusCards(dm, apo, flo, vo, ppo),
				E('div',{'style':'margin-top:12px'}, renderPpeTerminal(ppe, ppePauseButton))
			]),
		]);

		// Data fetch + DOM update function — called immediately and via poll
		var fetchData = L.bind(function() {
			return callGetOverview().then(L.bind(function(overview) {
				overview = overview || {};
				var d = [
					overview.status, overview.ppe, overview.token, overview.frame,
					overview.vlan, overview.tx, overview.mode, overview.bypass,
					overview.wan, overview.jitter, overview.alerts, overview.wifi,
					overview.bridge, overview.flow, overview.pppoe, overview.apmode,
					overview.eth
				];
				injectCSS();
				var st=d[0]||{}, ppe=d[1]||{}, ti=d[2]||{}, fe=d[3]||{};
				var vo=d[4]||{}, txs=d[5]||{}, dm=d[6]||{};
				var bypass=d[7]||{}, wan=d[8]||{};
				var jitter=d[9]||{}, alertData=d[10]||{};
				var wifi=d[11]||{}, bridge=d[12]||{};
				var flo=d[13]||{}, ppo=d[14]||{}, apo=d[15]||{};
				var eth=d[16]||{};
				var mode = dm.mode || 'router';
				latestPpe = ppe;

				// WAN latency dial update
				var hwBuf = hwBufferState(fe, ppe, mode);
				var cs = compassState(bypass, hwBuf, jitter, wan, wifi, bridge, mode);
				updateLatencySVG(cs, jitter, ppe, ti);
				updateCompassCards(cs, bypass, jitter, wan, wifi, bridge, mode);

				// CPU/NPU Load compass update
				updateCpuNpuCompassSVG(cs, ppe, st, ti);

				// WiFi band tachometers
				var wbands = (wifi && Array.isArray(wifi.bands)) ? wifi.bands : [];
				var wFallback = st.npu_loaded ? 'npu' : 'dma';
				for (var wb = 0; wb < 3; wb++) {
					var wws = null;
					for (var wj = 0; wj < wbands.length; wj++) if (wbands[wj].band === wb) { wws = wbands[wj]; break; }
					updateWifiBandSVG(wb, wws, (getTxQueue(ti, wb) || { type: wFallback }).type, ppe);
				}

				// Conflict alerts
				var alertWrap = document.getElementById('conflict-alerts');
				if (alertWrap) {
					var fresh = renderConflictAlerts(alertData);
					alertWrap.innerHTML = fresh.innerHTML;
				}

				// Mode and acceleration cards
				updateModeStatusCards(dm, apo, flo, vo, ppo);

				// Ethernet port gauges — compute per-port Mbps deltas from cumulative byte counters
				var ethPorts = (eth && Array.isArray(eth.ports)) ? eth.ports : [];
				var now = Date.now() / 1000;
				ethPorts.forEach(function(p) {
					var prev = _prevEthBytes[p.iface];
					var txMbps = 0, rxMbps = 0;
					if (prev && prev.time) {
						var dt = now - prev.time;
						if (dt > 0) {
							txMbps = Math.max(0, (p.tx_bytes - prev.tx) * 8 / dt / 1e6);
							rxMbps = Math.max(0, (p.rx_bytes - prev.rx) * 8 / dt / 1e6);
						}
					}
					_prevEthBytes[p.iface] = { tx: p.tx_bytes, rx: p.rx_bytes, time: now };
					if (!_maxEthMbps[p.iface] || txMbps > _maxEthMbps[p.iface]) _maxEthMbps[p.iface] = Math.max(txMbps, 100);
					if (rxMbps > _maxEthMbps[p.iface]) _maxEthMbps[p.iface] = rxMbps;
					updateEthPortSVG(p, txMbps, rxMbps, ppe);
				});

				// PPE terminal
				if (!ppeTablePaused) updatePpeTerminal(latestPpe);
			},this));
		}, this);

		// Fetch data immediately (page shows with defaults, then updates)
		fetchData();
		// Poll for periodic updates
		poll.add(fetchData, 5);

		return view;
	},

	handleSaveApply: null, handleSave: null, handleReset: null
});
