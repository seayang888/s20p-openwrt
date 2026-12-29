'use strict';
/*
 * LuCI Pulse Theme - sidebar menu renderer
 * Derived from luci-theme-bootstrap menu-bootstrap.js (Apache License 2.0)
 */
'require baseclass';
'require ui';

const GROUP_ICONS = {
	status: '🍀', system: '⚙️', network: '📡', services: '🧩', nas: '💾',
	vpn: '🔒', firewall: '🛡️', statistics: '📊', docker: '🐳', modem: '📶',
	apps: '🧺', admin: '🛠️', routing: '🧭', qos: '🎚️', log: '📜'
};

const ITEM_ICONS = {
	overview: '🌤️', routes: '🧭', firewall: '🛡️', diagnostics: '🔍', realtime: '📈',
	wireless: '📶', switch: '🔀', interfaces: '🔌', network: '📡', dhcp: '🕸️',
	hosts: '💻', static: '📌', dns: '🌐', ipset: '🧷',
	system: '⚙️', admin: '🔑', software: '📦', startup: '🚀', cron: '⏰',
	mounts: '💽', led: '💡', flash: '💾', reboot: '🔄', backup: '🗂️',
	packages: '📦', opkg: '📦', package_manager: '📦', language: '🈶', sshkeys: '🗝️',
	log: '📜', syslog: '📜', kernel: '🧾', systemlog: '🧾', dmesg: '🧾',
	processes: '🧵', iptables: '🛡️', load: '📉', bandwidth: '🎚️', nlbwmon: '🎚️',
	statistics: '📊', graphs: '📈', nlbw: '🎚️',
	vpn: '🔒', openvpn: '🔐', wireguard: '🧵', zerotier: '🌌',
	docker: '🐳', containers: '📦', images: '🖼️', networks: '🕸️',
	ports: '🔢', vlan: '🎨', macs: '🏷️', mirror: '🔁', isolation: '🚧',
	eee: '🌱', lldp: '📋', qos: '🎚️', bonding: '🔗', multicast: '📮',
	uart: '🔧', fan: '🌀', poe: '⚡', reboot2: '🔄', logout: '🚪',
	tools: '🧰', terminal: '⌨️', ttyd: '⌨️', filebrowser: '🗂️',
	daed: '🧦', openclash: '🐱', clash: '🐱', passwall: '🧦', passwall2: '🧦',
	shadowsocksr: '🧦', ssrplus: '🧦', v2ray: '🚀', byedpi: '🧦'
};

/*
 * 按完整菜单路径匹配，比只认节点名可靠：同一个名字（如 firewall）在
 * 状态、网络、防火墙几个分组里含义完全不同。
 */
const PATH_ICONS = {
	'status/overview': '🌤️', 'status/routes': '🧭', 'status/firewall': '🛡️',
	'status/syslog': '📜', 'status/processes': '🧵', 'status/realtime': '📈',
	'status/iptables': '🛡️', 'status/load': '📉', 'status/bandwidth': '🎚️',
	'status/nlbwmon': '📊', 'status/iptables6': '🛡️',
	'system/system': '⚙️', 'system/admin': '🔑', 'system/admin/sshkeys': '🗝️',
	'system/software': '📦', 'system/package_manager': '📦', 'system/opkg': '📦',
	'system/startup': '🚀', 'system/crontab': '⏰', 'system/mounts': '💽',
	'system/leds': '💡', 'system/flash': '💾', 'system/reboot': '🔄',
	'system/backup': '🗂️', 'system/terminal': '⌨️', 'system/language': '🈶',
	'system/upgrade': '⬆️', 'system/attendedsysupgrade': '⬆️',
	'network/network': '🔌', 'network/routes': '🧭', 'network/dhcp': '🕸️',
	'network/dns': '🌐', 'network/diagnostics': '🔍', 'network/hosts': '💻',
	'network/switch': '🔀', 'network/wireless': '📶', 'network/firewall': '🛡️',
	'services/services': '🧩', 'services/daed': '🧦', 'services/openclash': '🐱',
	'vpn/vpn': '🔒', 'docker/docker': '🐳', 'statistics/statistics': '📊'
};

/*
 * 节点名和路径都没命中的兜底：按标题关键字猜一个像样的图标。
 * 顺序有意义，先精确后宽泛，否则「系统日志」会被「系统」那条先吃掉。
 */
const TITLE_RULES = [
	[/防火墙|firewall|iptables/i, '🛡️'],
	[/系统日志|syslog/i, '📜'],
	[/内核日志|dmesg|kernel/i, '🧾'],
	[/进程|process/i, '🧵'],
	[/软件包|package|opkg/i, '📦'],
	[/升级|upgrade|刷机/i, '⬆️'],
	[/备份|恢复|backup/i, '🗂️'],
	[/重启|关机|reboot/i, '🔄'],
	[/终端|命令行|terminal|ttyd/i, '⌨️'],
	[/挂载|磁盘|mount|disk/i, '💽'],
	[/计划任务|cron|定时/i, '⏰'],
	[/启动项|开机|startup/i, '🚀'],
	[/路由|route/i, '🧭'],
	[/接口|interface|端口|port/i, '🔌'],
	[/dhcp|dns/i, '🌐'],
	[/诊断|诊断|ping|traceroute|diagnos/i, '🔍'],
	[/实时|流量|realtime|bandwidth/i, '📈'],
	[/无线|wifi|wireless/i, '📶'],
	[/交换机|switch|vlan/i, '🔀'],
	[/主机|host|客户端|client/i, '💻'],
	[/代理|clash|daed|passwall|v2ray|ssr|分流/i, '🧦'],
	[/统计|图表|statistic|graph|nlbw/i, '📊'],
	[/容器|docker|镜像/i, '🐳'],
	[/vpn|openvpn|wireguard|zerotier/i, '🔒'],
	[/权限|管理权|密码|admin|ssh/i, '🔑'],
	[/系统|system|设置|配置/i, '⚙️'],
	[/网络|network|网卡/i, '📡'],
	[/服务|service|应用|app/i, '🧩']
];

const EMOJI_KEYS = {
	'🍀': 'status', '⚙': 'gear', '📡': 'net', '🧩': 'apps',
	'💾': 'disk', '🔒': 'lock', '🛡': 'shield', '📊': 'chart',
	'🐳': 'container', '📶': 'wifi', '🧺': 'apps', '🛠': 'sliders',
	'🧭': 'compass', '🎚': 'sliders', '📜': 'log', '🌤': 'dashboard',
	'🔍': 'search', '📈': 'trend', '🔌': 'plug', '🕸': 'nodes',
	'💻': 'monitor', '📌': 'pin', '🌐': 'globe', '🧷': 'layers',
	'🔑': 'key', '📦': 'box', '🚀': 'play', '⏰': 'clock',
	'💽': 'disk', '💡': 'bulb', '🔄': 'refresh', '🗂': 'archive',
	'🈂': 'type', '🗝': 'key', '🧾': 'doc', '🧵': 'cpu',
	'📉': 'trend', '🖼': 'image', '🔢': 'hash', '🎨': 'palette',
	'🏷': 'tag', '🔁': 'refresh', '🚧': 'alert', '🌱': 'leaf',
	'📋': 'clipboard', '🔗': 'link', '🔧': 'sliders', '🌀': 'fan',
	'⚡': 'bolt', '🚪': 'exit', '⌨': 'terminal', '🧦': 'proxy',
	'🐱': 'proxy', '🌌': 'proxy', '📄': 'doc', '📮': 'nodes', '🔐': 'lock'
};

function pulse_icon(ctx) {
	var raw = pulse_emoji(ctx).replace(/\uFE0F/g, '');
	return EMOJI_KEYS[raw] || 'doc';
}

function pulse_emoji(ctx) {
	const path = ctx.path || '';
	const name = ctx.name || '';
	const title = ctx.title ? String(ctx.title) : '';

	if (PATH_ICONS[path])
		return PATH_ICONS[path];
	if (ITEM_ICONS[name])
		return ITEM_ICONS[name];

	const hay = path + ' ' + name + ' ' + title;
	for (let i = 0; i < TITLE_RULES.length; i++)
		if (TITLE_RULES[i][0].test(hay))
			return TITLE_RULES[i][1];

	if (ctx.group && GROUP_ICONS[ctx.group])
		return GROUP_ICONS[ctx.group];

	return '📄';
}

return baseclass.extend({
	__init__() {
		ui.menu.load().then((tree) => this.render(tree));
	},

	render(tree) {
		this.renderModeMenu(tree);
		this.renderTabMenus(tree);
	},

	renderTabMenus(tree) {
		const path = L.env.dispatchpath || [];

		if (path.length < 3)
			return;

		let node = tree, url = '';

		for (let i = 0; i < 3 && node; i++) {
			node = node.children[path[i]];
			url = url + (url ? '/' : '') + path[i];
		}

		if (node)
			this.renderTabMenu(node, url);
	},

	renderTabMenu(tree, url, level) {
		const container = document.querySelector('#tabmenu');
		if (!container)
			return E([]);

		const ul = E('ul', { 'class': 'tabs' });
		const children = ui.menu.getChildren(tree);
		let activeNode = null;

		children.forEach((child) => {
			const isActive = (L.env.dispatchpath[3 + (level || 0)] == child.name);
			ul.appendChild(E('li', { 'class': 'pulse-tab' + (isActive ? ' active' : '') }, [
				E('a', { 'href': L.url(url, child.name) }, [ _(child.title) ])
			]));
			if (isActive)
				activeNode = child;
		});

		if (ul.children.length == 0)
			return E([]);

		container.appendChild(ul);
		container.style.display = '';

		if (activeNode)
			this.renderTabMenu(activeNode, url + '/' + activeNode.name, (level || 0) + 1);

		return ul;
	},

	renderModeMenu(tree) {
		const ul = document.querySelector('#modemenu');
		if (!ul)
			return;

		const children = ui.menu.getChildren(tree);
		const path = L.env.dispatchpath || [];

		children.forEach((child, index) => {
			const isActive = path.length ? (child.name === path[0]) : (index === 0);

			ul.appendChild(E('li', { 'class': isActive ? 'active' : '' }, [
				E('a', { 'href': L.url(child.name) }, [ _(child.title) ])
			]));

			if (isActive)
				this.renderMainMenu(child, child.name, 0, path);
		});

		if (ul.children.length > 1)
			ul.style.display = '';
	},

	renderMainMenu(tree, url, level, path) {
		const ul = (level > 0)
			? E('ul', { 'class': (level > 1) ? 'pulse-sub pulse-sub2' : 'pulse-sub' })
			: document.querySelector('#topmenu');

		if (!ul)
			return E([]);

		const children = ui.menu.getChildren(tree);
		const idx = level + 1;

		children.forEach((child) => {
			const childUrl = url + '/' + child.name;
			const sub = (level < 2) ? this.renderMainMenu(child, childUrl, level + 1, path) : null;
			const hasSub = !!(sub && sub.children && sub.children.length);
			const isActive = (path[idx] === child.name);

			if (!level) {
				/*
				 * 分组标题里带上当前页名（如「状态 - 概览」）：
				 * 侧栏折叠起来时也能一眼看出自己在哪个分组的哪一页。
				 */
				let curTitle = null;
				if (hasSub) {
					const actCl = sub.querySelector('li.pulse-item.active > a > .cl');
					if (actCl && actCl.textContent.trim())
						curTitle = actCl.textContent.trim();
				}

				const kids = [
					E('span', { 'class': 'ci pulse-ic ic-' + pulse_icon({
						path: child.name, name: child.name,
						title: _(child.title), group: child.name
					}) }, []),
					E('span', { 'class': 'cl' }, curTitle
						? [ _(child.title), E('span', { 'class': 'pulse-sep' }, [ ' - ' ]),
						    E('span', { 'class': 'pulse-cur' }, [ curTitle ]) ]
						: [ _(child.title) ])
				];

				if (hasSub)
					kids.push(E('span', { 'class': 'cx' }, [ '▾' ]));

				const head = E('a', {
					'class': 'pulse-group-h',
					'href': hasSub ? '#' : L.url(url, child.name)
				}, kids);

				if (hasSub) {
					head.addEventListener('click', function(ev) {
						ev.preventDefault();
						this.parentNode.classList.toggle('open');
					});
				}

				const cls = ['pulse-group'];
				if (isActive)
					cls.push('active');
				/* Pulse：侧栏默认全展开，分组标题当小节标签用 */
				if (hasSub)
					cls.push('open');

				const parts = [ head ];
				if (hasSub)
					parts.push(sub);

				ul.appendChild(E('li', { 'class': cls.join(' ') }, parts));
			}
			else {
				const kids = [];

				if (level === 1)
					kids.push(E('span', { 'class': 'ci pulse-ic ic-' + pulse_icon({
						path: childUrl, name: child.name,
						title: _(child.title), group: url.split('/')[0]
					}) }, []));

				kids.push(E('span', { 'class': 'cl' }, [ _(child.title) ]));

				const parts = [
					E('a', { 'href': L.url(url, child.name) }, kids)
				];

				if (hasSub)
					parts.push(sub);

				const cls = ['pulse-item'];
				if (level > 1)
					cls.push('pulse-item-sub');
				if (isActive)
					cls.push('active');

				ul.appendChild(E('li', { 'class': cls.join(' ') }, parts));
			}
		});

		ul.style.display = '';

		return ul;
	}
});