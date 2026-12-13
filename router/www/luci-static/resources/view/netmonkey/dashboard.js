'use strict';
'require view';

return view.extend({
	render: function() {
		var host = window.location.hostname || '192.168.1.1';
		var boardUrl = 'http://' + host + ':8090/';
		var iframeUrl = boardUrl + '?v=' + Date.now();

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', { 'name': 'content' }, _('NetMonkey Control Board')),
			E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px;' }, [
				E('a', {
					'class': 'cbi-button cbi-button-action',
					'href': boardUrl,
					'target': '_blank',
					'rel': 'noopener noreferrer'
				}, _('Open Fullscreen NetMonkey (:8090)')),
				E('span', { 'style': 'color:#64748b;font-size:0.9em;' },
					_('Embedded via HTTP (:8090) to prevent mobile SSL errors.'))
			]),
			E('iframe', {
				'src': iframeUrl,
				'style': 'width:100%;height:calc(100vh - 180px);min-height:600px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;',
				'loading': 'lazy'
			})
		]);
	},
	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
