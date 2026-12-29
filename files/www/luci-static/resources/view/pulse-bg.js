'use strict';
/*
 * LuCI Pulse theme - 主题壁纸
 *
 * 图库放在 /www/luci-static/pulse/bg/，模板（header.ut）每次渲染随机挑一张，
 * 输出成 --pulse-bg 变量；这里只负责上传 / 删除 / 选固定图。
 */
'require view';
'require rpc';
'require ui';
'require uci';

var callList = rpc.declare({
	object: 'luci.pulse_bg',
	method: 'files',
	expect: { '': { files: [] } }
});

var callAvail = rpc.declare({
	object: 'luci.pulse_bg',
	method: 'avail',
	expect: { '': { avail: 0 } }
});

var callRename = rpc.declare({
	object: 'luci.pulse_bg',
	method: 'rename',
	params: [ 'newname' ],
	expect: { '': {} }
});

var callRemove = rpc.declare({
	object: 'luci.pulse_bg',
	method: 'remove',
	params: [ 'filename' ],
	expect: { '': {} }
});

var BG_URL = '/luci-static/pulse/bg/';
var MAX_BYTES = 8388608;

function failText(code) {
	switch (code) {
	case 1: return _('文件名不合法：不能含空格、引号、斜杠等字符，且不超过 64 个字符。');
	case 2: return _('只支持 jpg / jpeg / png / gif / webp 图片。');
	case 3: return _('临时文件异常，请重试。');
	case 4: return _('没有收到上传的文件。');
	case 5: return _('文件大小需在 1 KB 到 8 MB 之间。');
	case 6: return _('文件内容不是有效图片（扩展名与实际格式不符）。');
	case 7: return _('同名文件已存在，请改名后重试。');
	case 8: return _('无法创建图库目录。');
	case 9: return _('写入图库失败，可能是空间不足。');
	default: return _('操作失败（错误码 %d）。').format(code);
	}
}

function humanSize(bytes) {
	if (bytes >= 1048576)
		return '%.1f MB'.format(bytes / 1048576);
	if (bytes >= 1024)
		return '%.0f KB'.format(bytes / 1024);
	return '%d B'.format(bytes);
}

return view.extend({
	load: function() {
		return Promise.all([
			L.resolveDefault(callList(), { files: [] }),
			L.resolveDefault(callAvail(), { avail: 0 }),
			uci.load('pulse')
		]);
	},

	render: function(data) {
		var files = (data[0] && data[0].files) || [];
		var avail = (data[1] && data[1].avail) || 0;
		var random = uci.get('pulse', 'main', 'random');
		var fixed = uci.get('pulse', 'main', 'fixed') || '';

		if (random == null || random === '')
			random = '1';

		var input = E('input', {
			'type': 'file',
			'accept': 'image/webp,image/jpeg,image/png,image/gif',
			'style': 'display:none'
		});

		input.addEventListener('change', function() {
			if (!input.files || !input.files.length)
				return;

			var file = input.files[0];
			var name = file.name.replace(/\s+/g, '-').replace(/[\\/:*?"<>|]/g, '-');

			if (file.size > MAX_BYTES) {
				ui.addNotification(null, E('p', _('文件超过 8 MB，请先压缩。')));
				input.value = '';
				return;
			}

			ui.showModal(_('正在上传…'), [
				E('p', { 'class': 'spinning' }, [ _('请稍候，正在写入路由器…') ])
			]);

			ui.uploadFile('/tmp/pulse_bg.tmp', input).then(function() {
				return callRename(name);
			}).then(function(res) {
				ui.hideModal();
				if (res && res.result === 0)
					location.reload();
				else
					throw new Error(failText(res ? res.result : -1));
			}).catch(function(e) {
				ui.hideModal();
				ui.addNotification(null, E('p', e.message));
			}).then(function() {
				input.value = '';
			});
		});

		function doRemove(name) {
			if (!confirm(_('确定删除壁纸 %s？').format(name)))
				return;

			callRemove(name).then(function(res) {
				if (res && res.result === 0)
					location.reload();
				else
					ui.addNotification(null, E('p', failText(res ? res.result : -1)));
			});
		}

		function saveMode(isRandom, name) {
			uci.set('pulse', 'main', 'random', isRandom ? '1' : '0');
			uci.set('pulse', 'main', 'fixed', isRandom ? '' : (name || ''));

			return uci.save().then(function() {
				return uci.apply();
			}).then(function() {
				location.reload();
			}).catch(function(e) {
				ui.addNotification(null, E('p', e.message));
			});
		}

		var rows = files.map(function(f) {
			var url = BG_URL + encodeURIComponent(f.name);
			var isFixed = (!random || random === '0') && fixed === f.name;

			return E('tr', { 'class': 'tr' + (isFixed ? ' pulse-bg-fixed' : '') }, [
				E('td', { 'class': 'td' }, [
					E('div', {
						'class': 'pulse-bg-thumb',
						'style': 'background-image:url("%s");width:132px;height:74px;border-radius:12px;background-size:cover;background-position:center center;flex:0 0 auto'.format(url)
					})
				]),
				E('td', { 'class': 'td' }, [ f.name ]),
				E('td', { 'class': 'td' }, [ humanSize(f.size) ]),
				E('td', { 'class': 'td' }, [
					E('button', {
						'class': 'btn cbi-button cbi-button-action',
						'click': function() { saveMode(false, f.name); }
					}, [ isFixed ? _('当前固定') : _('设为固定') ]),
					' ',
					E('button', {
						'class': 'btn cbi-button cbi-button-remove',
						'click': function() { doRemove(f.name); }
					}, [ _('删除') ])
				])
			]);
		});

		var table = E('table', { 'class': 'table cbi-section-table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, [ _('预览') ]),
				E('th', { 'class': 'th' }, [ _('文件名') ]),
				E('th', { 'class': 'th' }, [ _('大小') ]),
				E('th', { 'class': 'th' }, [ _('操作') ])
			])
		].concat(rows));

		return E([
			E('h2', [ _('主题壁纸') ]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', [ _('图库') ]),
				E('p', { 'class': 'cbi-section-descr' }, [
					_('模板每次渲染时从图库随机挑一张（登录页与后台共用）。图片只在本机，不请求外网。剩余空间：%s').format(humanSize(avail))
				])
			].concat(files.length ? [ table ] : [
				E('p', { 'class': 'cbi-section-descr' }, [
					E('em', [ _('图库还是空的：上传一张，或把图片放到 /www/luci-static/pulse/bg/。') ])
				])
			])),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', [ _('上传') ]),
				E('p', { 'class': 'cbi-section-descr' }, [
					_('支持 jpg / jpeg / png / gif / webp，单张 1 KB – 8 MB。文件名不要带空格。')
				]),
				input,
				E('button', {
					'class': 'btn cbi-button cbi-button-action important',
					'click': function() { input.click(); }
				}, [ _('选择图片上传') ])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', [ _('显示方式') ]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, [ _('选图') ]),
					E('div', { 'class': 'cbi-value-field' }, [
						E('label', {}, [
							E('input', {
								'type': 'radio',
								'name': 'pulse-bg-mode',
								'checked': random === '1' ? '' : null,
								'change': function() { saveMode(true, null); }
							}),
							' ', _('每次刷新随机一张')
						]),
						E('br'),
						E('label', {}, [
							E('input', {
								'type': 'radio',
								'name': 'pulse-bg-mode',
								'checked': random === '0' ? '' : null,
								'disabled': files.length ? null : ''
							}),
							' ', _('固定使用上面「设为固定」的那张')
						])
					])
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
