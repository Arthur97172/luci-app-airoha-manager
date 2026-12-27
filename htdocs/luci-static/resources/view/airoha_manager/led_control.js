'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

/*
 * Restart the ledcontrol init script through ubus so that the LED state changes
 * immediately, without the user having to reboot the device.
 *
 * The matching ACL grants are  read > ubus > rc > [ "list" ]  and
 * write > ubus > rc > [ "init" ]  in
 * root/usr/share/rpcd/acl.d/luci-app-airoha-manager.json.
 */
var callRcInit = rpc.declare({
	object: 'rc',
	method: 'init',
	params: [ 'name', 'action' ]
});

var ledCSS = '\
.led-control{--fan-blue:#00c8ff;--fan-green:#00cc44;--fan-amber:#f5a623;--fan-red:#d0021b;padding-bottom:20px}\
.led-control .cbi-section{position:relative;background:var(--fan-card-bg);border:1px solid var(--fan-border);border-radius:12px;padding:18px;margin:14px 0!important;box-sizing:border-box;box-shadow:0 5px 18px var(--fan-shadow);overflow:hidden}\
.led-control .cbi-section>h3{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:700;letter-spacing:.2px;margin:0 0 14px;padding:0 0 12px;border-bottom:1px solid var(--fan-border);color:var(--fan-text)}\
.led-control .cbi-section>h3:before{content:"";display:block;width:5px;height:20px;border-radius:99px;background:linear-gradient(180deg,var(--fan-blue),var(--fan-green));box-shadow:0 0 12px rgba(0,200,255,.25)}\
.led-control .cbi-section-descr{color:var(--fan-muted);font-size:12px;line-height:1.6;margin:-4px 0 12px}\
.led-control .cbi-value{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:4px 12px;border-bottom:1px solid var(--fan-border);padding:12px 0;margin:0}\
.led-control .cbi-value:last-child{border-bottom:0}\
.led-control .cbi-value-title{grid-column:1;grid-row:1;width:auto;max-width:100%;padding:0;text-align:left;color:var(--fan-text);font-size:13px;font-weight:600;line-height:20px}\
.led-control .cbi-value-description{grid-column:1/-1;grid-row:2;display:block;padding:0;text-align:left;color:var(--fan-muted);font-size:11px;font-weight:400;line-height:1.45;margin:0}\
.led-control .cbi-value-field{display:contents}\
.led-control .cbi-value-field>.cbi-checkbox{grid-column:2;grid-row:1;height:20px;min-height:0;align-items:center;justify-content:flex-start}\
.led-control .cbi-value-field input:not([type="checkbox"]):not([type="radio"]){width:100%;box-sizing:border-box;min-height:38px;padding:8px 11px;border:1px solid var(--fan-border);border-radius:7px;background:var(--fan-input-bg);color:var(--fan-text);font-size:13px;transition:border-color .18s,box-shadow .18s,background .18s}\
.led-control .cbi-value-field input:not([type="checkbox"]):not([type="radio"]):hover{border-color:var(--fan-blue)}\
.led-control .cbi-value-field input:not([type="checkbox"]):not([type="radio"]):focus{border-color:var(--fan-blue);background:var(--fan-card-bg);box-shadow:0 0 0 3px rgba(0,200,255,.14);outline:0}\
.led-control .cbi-value-field input[type="checkbox"]{width:20px!important;height:20px!important;min-height:0;padding:0;margin:0;border:2px solid var(--fan-border);border-radius:6px;background-color:var(--fan-input-bg);accent-color:var(--fan-blue);box-sizing:border-box;cursor:pointer;vertical-align:middle;transition:border-color .18s,background-color .18s,box-shadow .18s}\
.led-control .cbi-value-field input[type="checkbox"]:hover{border-color:var(--fan-blue)}\
.led-control .cbi-value-field input[type="checkbox"]:focus-visible{outline:0;border-color:var(--fan-blue);box-shadow:0 0 0 3px rgba(0,200,255,.22)}\
.led-control .cbi-value-field input[type="checkbox"]:checked{border-color:var(--fan-blue);background-color:var(--fan-blue);box-shadow:0 0 0 3px rgba(0,200,255,.18)}\
.led-control .cbi-value.hidden{display:none!important}\
@media(max-width:640px){.led-control{padding-bottom:12px}.led-control .cbi-section{padding:13px;margin:11px 0!important}.led-control .cbi-value{grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:11px 0}.led-control .cbi-value-title{grid-column:1;grid-row:1;margin-bottom:0}.led-control .cbi-value-field>.cbi-checkbox{grid-column:2;grid-row:1;justify-content:flex-end}.led-control .cbi-value-field>.cbi-value-description{grid-column:1/-1;grid-row:2}}\
';

var _ledDarkMode = null;

function isLEDDarkMode() {
	var els = [document.body, document.querySelector('.main-content'), document.querySelector('#maincontent'), document.querySelector('.cbi-map')];
	for (var i = 0; i < els.length; i++) {
		if (!els[i]) continue;
		var rgb = window.getComputedStyle(els[i]).backgroundColor.match(/\d+/g);
		if (!rgb || rgb.length < 3) continue;
		return (parseInt(rgb[0]) * 299 + parseInt(rgb[1]) * 587 + parseInt(rgb[2]) * 114) / 1000 < 128;
	}
	return document.querySelectorAll('link[href*="dark"],link[href*="glass"]').length > 0;
}

function injectLEDCSS() {
	var el = document.getElementById('led-control-theme-css');
	if (!el) {
		el = document.createElement('style');
		el.id = 'led-control-theme-css';
		document.head.appendChild(el);
	}
	var dark = isLEDDarkMode();
	if (dark === _ledDarkMode) return;
	_ledDarkMode = dark;
	el.textContent = ledCSS + (dark
		? ':root{--fan-card-bg:#1e1e1e;--fan-input-bg:#252525;--fan-border:#333;--fan-muted:#a3a3a3;--fan-text:#ececec;--fan-shadow:rgba(0,0,0,.24)}'
		: ':root{--fan-card-bg:#fff;--fan-input-bg:#f7f9fb;--fan-border:#d0d0d0;--fan-muted:#666;--fan-text:#222;--fan-shadow:rgba(40,65,90,.08)}');
}

return view.extend({
	load: function() {
		return uci.load('ledcontrol');
	},

	render: function() {
		var m, s, o;

		m = new form.Map('ledcontrol', _('LED Control'),
			_('Turn the device status LEDs and the network port LEDs on or off independently.'));

		s = m.section(form.NamedSection, 'global', 'ledcontrol', _('Global Settings'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.Flag, 'status_leds', _('Enable Status LEDs'),
			_('Controls the device status LEDs, such as the power, Wi-Fi or USB indicators.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Flag, 'net_leds', _('Enable Network Port LEDs'),
			_('Controls the network port LEDs, identified by "wan", "lan", "port", "eth", "sw" or "gphy" in their name. Wi-Fi LEDs are status LEDs.'));
		o.default = '1';
		o.rmempty = false;

		return m.render().then(function(mapNode) {
			mapNode.classList.add('led-control');
			injectLEDCSS();
			return mapNode;
		});
	},

	handleSaveApply: function(ev, mode) {
		return this.handleSave(ev).then(function() {
			/*
			 * Commit the staged UCI change first, so that the init script
			 * restarted below already reads the new switch values.
			 *
			 * uci.apply() is the raw ubus RPC rather than the HTTP endpoint
			 * the stock footer posts to, and it answers UBUS_STATUS_NO_DATA
			 * when there is nothing staged to commit - which is exactly the
			 * case when Save & Apply is pressed without touching a switch.
			 * Ask uci.changes() for the staged changeset and commit only when
			 * it is non-empty.
			 */
			return uci.changes();
		}).then(function(changes) {
			var pending = 0;

			for (var config in changes)
				pending += changes[config].length;

			return pending ? uci.apply() : null;
		}).then(function() {
			return callRcInit('ledcontrol', 'restart');
		}).then(function() {
			/*
			 * Reload so the form shows the committed state. No success toast:
			 * the reload replaces the page a moment later. The error branch
			 * keeps its notification, because on failure nothing reloads.
			 */
			window.location.reload();
		}).catch(function(err) {
			ui.addNotification(null, E('p', _('Failed to apply the LED settings: %s').format(err)), 'error');
		});
	}
});
