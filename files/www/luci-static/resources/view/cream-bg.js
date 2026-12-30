'use strict';
/*
 * LuCI Cream theme - 主题壁纸
 *
 * Cream（淡蓝）与 Rose（暖粉）两套皮肤各有一个图库，互不影响：
 *   cream -> /www/luci-static/cream/bg/       配置 /etc/config/cream 的 main 段
 *   rose  -> /www/luci-static/cream-rose/bg/  配置 /etc/config/cream 的 rose 段
 * 模板（各自 header.ut）每次渲染从本皮肤的图库里随机挑一张，输出成 --cream-bg
 * 变量（登录页和后台共用）；这里只负责按皮肤上传 / 删除 / 选固定图。
 */
'require view';
'require rpc';
'require ui';
'require uci';

var SKINS = [
	{ id: 'cream', label: 'Cream（淡蓝）', dir: '/luci-static/cream/bg/', cfg: 'main' },
	{ id: 'rose',  label: 'Rose（暖粉）',  dir: '/luci-static/cream-rose/bg/', cfg: 'rose' }
];

var callList = rpc.declare({
	object: 'luci.cream_bg',
	method: 'files',
	params: [ 'skin' ],
	expect: { '': { files: [] } }
});

var callAvail = rpc.declare({
	object: 'luci.cream_bg',
	method: 'avail',
	params: [ 'skin' ],
	expect: { '': { avail: 0 } }
});

var callRename = rpc.declare({
	object: 'luci.cream_bg',
	method: 'rename',
	params: [ 'newname', 'skin' ],
	expect: { '': {} }
});

var callRemove = rpc.declare({
	object: 'luci.cream_bg',
	method: 'remove',
	params: [ 'filename', 'skin' ],
	expect: { '': {} }
});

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

function skinDir(skin) {
	for (var i = 0; i < SKINS.length; i++)
		if (SKINS[i].id === skin)
			return SKINS[i].dir;
	return SKINS[0].dir;
}

function skinCfg(skin) {
	for (var i = 0; i < SKINS.length; i++)
		if (SKINS[i].id === skin)
			return SKINS[i].cfg;
	return SKINS[0].cfg;
}

return view.extend({
	load: function() {
		return Promise.all([
			Promise.all(SKINS.map(function(s) { return L.resolveDefault(callList(s.id), { files: [] }); })),
			L.resolveDefault(callAvail(SKINS[0].id), { avail: 0 }),
			uci.load('cream'),
			uci.load('luci')
		]);
	},

	render: function(data) {
		var lists = data[0] || [];
		var avail = (data[1] && data[1].avail) || 0;
		var active = uci.get('luci', 'main', 'mediaurlbase') || '';

		var self = this;

		function doRemove(skin, name) {
			if (!confirm(_('确定删除壁纸 %s？').format(name)))
				return;

			callRemove(name, skin).then(function(res) {
				if (res && res.result === 0)
					location.reload();
				else
					ui.addNotification(null, E('p', failText(res ? res.result : -1)));
			});
		}

		function saveMode(skin, isRandom, name) {
			var cfg = skinCfg(skin);

			uci.set('cream', cfg, 'random', isRandom ? '1' : '0');
			uci.set('cream', cfg, 'fixed', isRandom ? '' : (name || ''));

			return uci.save().then(function() {
				return uci.apply();
			}).then(function() {
				location.reload();
			}).catch(function(e) {
				ui.addNotification(null, E('p', e.message));
			});
		}

		function buildSection(skin, files) {
			var cfg = skinCfg(skin);
			var dir = skinDir(skin);
			var random = uci.get('cream', cfg, 'random');
			var fixed = uci.get('cream', cfg, 'fixed') || '';

			if (random == null || random === '')
				random = '1';

			var isActive = (active === '/luci-static/cream' && skin === 'cream') ||
				(active === '/luci-static/cream-rose' && skin === 'rose');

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

				ui.uploadFile('/tmp/cream_bg_' + skin + '.tmp', input).then(function() {
					return callRename(name, skin);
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

			var rows = files.map(function(f) {
				var url = dir + encodeURIComponent(f.name);
				var isFixed = (!random || random === '0') && fixed === f.name;

				return E('tr', { 'class': 'tr' + (isFixed ? ' cream-bg-fixed' : '') }, [
					E('td', { 'class': 'td' }, [
						E('div', {
							'class': 'cream-bg-thumb',
							'style': 'background-image:url("%s");width:132px;height:74px;border-radius:12px;background-size:cover;background-position:center center;flex:0 0 auto'.format(url)
						})
					]),
					E('td', { 'class': 'td' }, [ f.name ]),
					E('td', { 'class': 'td' }, [ humanSize(f.size) ]),
					E('td', { 'class': 'td' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-action',
							'click': function() { saveMode(skin, false, f.name); }
						}, [ isFixed ? _('当前固定') : _('设为固定') ]),
						' ',
						E('button', {
							'class': 'btn cbi-button cbi-button-remove',
							'click': function() { doRemove(skin, f.name); }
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

			var head = E('h3', {}, [
				skin === 'cream' ? _('Cream（淡蓝）') : _('Rose（暖粉）'),
				' ',
				E('span', {
					'class': 'label',
					'style': 'font-size:11px;font-weight:400;padding:1px 7px;border-radius:9px;'
						+ (isActive ? 'background:#2fa2c2;color:#fff' : 'background:rgba(128,140,155,.22);color:inherit')
				}, [ isActive ? _('当前皮肤') : _('未启用') ])
			]);

			var descr = E('p', { 'class': 'cbi-section-descr' }, [
				_('这套壁纸只在 %s 皮肤下生效，图库：%s；模板每次渲染随机挑一张（登录页与后台共用）。剩余空间：%s')
					.format(skin === 'cream' ? 'Cream（淡蓝）' : 'Rose（暖粉）', dir, humanSize(avail))
			]);

			var galleryBody = files.length ? [ descr, table ] : [
				descr,
				E('p', { 'class': 'cbi-section-descr' }, [
					E('em', [ _('图库还是空的：上传一张，或把图片放到 %s。').format(dir) ])
				])
			];

			return E('div', { 'class': 'cbi-section' }, [
				head
			].concat(galleryBody).concat([
				E('p', { 'class': 'cbi-section-descr' }, [
					_('支持 jpg / jpeg / png / gif / webp，单张 1 KB – 8 MB。文件名不要带空格。')
				]),
				input,
				E('button', {
					'class': 'btn cbi-button cbi-button-action important',
					'click': function() { input.click(); }
				}, [ _('选择图片上传') ]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, [ _('显示方式') ]),
					E('div', { 'class': 'cbi-value-field' }, [
						E('label', {}, [
							E('input', {
								'type': 'radio',
								'name': 'cream-bg-mode-' + skin,
								'checked': random === '1' ? '' : null,
								'change': function() { saveMode(skin, true, null); }
							}),
							' ', _('每次刷新随机一张')
						]),
						E('br'),
						E('label', {}, [
							E('input', {
								'type': 'radio',
								'name': 'cream-bg-mode-' + skin,
								'checked': random === '0' ? '' : null,
								'disabled': files.length ? null : ''
							}),
							' ', _('固定使用上面「设为固定」的那张')
						])
					])
				])
			]));
		}

		var sections = SKINS.map(function(s, i) {
			return buildSection(s.id, (lists[i] && lists[i].files) || []);
		});

		return E([
			E('h2', [ _('主题壁纸') ]),
			E('p', { 'class': 'cbi-section-descr' }, [
				_('Cream（淡蓝）与 Rose（暖粉）风格不同，各自一套图库，互不影响；皮肤在「系统 → 语言和界面 → 设计」里切换。')
			])
		].concat(sections));
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
