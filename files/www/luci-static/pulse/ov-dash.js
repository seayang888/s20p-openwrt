/*
 * LuCI 主题（Pulse / Cream / Rose）——「状态 → 概览」仪表盘
 *
 * 不改 LuCI 自带的 status/overview 视图：等它把 .cbi-section 渲染出来后，
 *   1) 把「系统 / 内存 / 存储 / 网络」四张旧卡片加 .ov-hide 藏掉；
 *   2) 在 #view 最前面插入自己的 #ov-dash，每 5s 自己取数重绘一遍。
 * 端口状态、DHCP 租约这些原有卡片保持原样显示在下面。
 *
 * 服务器端取数走主题自带的 rpcd 只读脚本 luci.pulse_ov / luci.cream_ov；
 * 其余数据全部是 LuCI 现成的 ubus 只读接口。
 * 所有样式挂在 ov-* 类名上，配色由各主题 cascade.css 里的 .ov-* 规则决定。
 */
(function () {
	'use strict';

	if (window.__ovDash) return;
	window.__ovDash = true;

	/*
	 * 登录后第一屏落在 /cgi-bin/luci/（LuCI 根路径默认就是「概览」），
	 * 从侧栏点回来才是 /cgi-bin/luci/admin/status/overview —— 两种路径都要认，
	 * 否则刚登录看到的是旧版式，点一下菜单再回来才变成新仪表盘。
	 */
	var ov_path = location.pathname;
	if (!/\/status\/overview(\/|\?|$)/.test(ov_path) && !/\/cgi-bin\/luci\/?$/.test(ov_path)) return;

	var POLL_MS = 5000;
	var HIDE_KEY = 'ov.hide.v1';
	var OV_OBJ = document.querySelector('.pulse-footer') ? 'luci.pulse_ov' : 'luci.cream_ov';
	var rid = 0;
	var st = { timer: null, busy: false, inited: false, prevNet: null, prevRapl: null, ticks: 0, M: null, hide: null };

	function loadHide() {
		try { return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}') || {}; } catch (e) { return {}; }
	}
	function saveHide() {
		try { localStorage.setItem(HIDE_KEY, JSON.stringify(st.hide)); } catch (e) {}
	}

	/* ---------- 小工具 ---------- */

	function esc(s) {
		return String(s == null ? '' : s)
			.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
	}

	function comma(n) {
		return String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	}

	function pct(a, b) {
		if (!b || b <= 0) return 0;
		return Math.max(0, Math.min(100, a / b * 100));
	}

	function fmtPct(x) {
		if (x >= 99.95) return '100%';
		return (+x || 0).toFixed(1) + '%';
	}

	function fmtBytes(n) {
		n = +n || 0;
		var u = [ 'B', 'KiB', 'MiB', 'GiB', 'TiB' ], i = 0;
		while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
		if (i === 0) return Math.round(n) + ' B';
		return n.toFixed(i >= 3 ? 2 : 1) + ' ' + u[i];
	}

	function fmtRate(bps) {
		var b = (+bps || 0) * 8;
		if (b >= 1e6) return (b / 1e6).toFixed(1) + ' Mbps';
		if (b >= 1e3) return Math.round(b / 1e3) + ' kbps';
		return Math.round(b) + ' bps';
	}

	function fmtUptime(s) {
		s = Math.max(0, +s || 0);
		var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600),
			m = Math.floor(s % 3600 / 60), ss = Math.floor(s % 60);
		var out = [];
		if (d) out.push(d + 'd');
		if (d || h) out.push(h + 'h');
		if (d || h || m) out.push(m + 'm');
		out.push(ss + 's');
		return out.join(' ');
	}

	function pad2(n) { return (n < 10 ? '0' : '') + n; }

	function url(path) {
		try { return L.url(path); } catch (e) { return '/cgi-bin/luci/' + path; }
	}

	function tr(s) {
		try { return (typeof window._ === 'function') ? window._(s) : s; } catch (e) { return s; }
	}

	/* ---------- 图标（线性，跟主题同风格，不用 emoji） ---------- */

	function ico(d) {
		return '<svg class="ov-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" ' +
			'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
	}

	var ICONS = {
		temp: ico('<path d="M8 2.4a1.5 1.5 0 0 1 1.5 1.5v4.9a2.8 2.8 0 1 1-3 0V3.9A1.5 1.5 0 0 1 8 2.4z"/><path d="M8 6.6v4.2"/>'),
		gauge: ico('<path d="M2.6 11.2a6 6 0 1 1 10.8 0"/><path d="M8 9.2 10.5 6.1"/>'),
		speed: ico('<circle cx="8" cy="8" r="5.6"/><path d="M8 4.9V8l2.2 1.3"/>'),
		net: ico('<path d="M3 5.5h9M9.8 3.2 12 5.5l-2.2 2.3"/><path d="M13 10.5H4M6.2 8.2 4 10.5l2.2 2.3"/>'),
		mem: ico('<rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.4"/><path d="M6.4 1.8v2M9.6 1.8v2M6.4 12.2v2M9.6 12.2v2M1.8 6.4h2M1.8 9.6h2M12.2 6.4h2M12.2 9.6h2"/>'),
		conn: ico('<circle cx="5" cy="8" r="2.2"/><circle cx="11" cy="8" r="2.2"/><path d="M7.2 8h1.6"/>')
	};

	/* ---------- 判定词 ---------- */

	function tempTone(c) { return c >= 85 ? 'bad' : c >= 70 ? 'warn' : 'ok'; }
	function tempWord(c) { return c >= 85 ? '过热' : c >= 70 ? '偏热' : c >= 55 ? '温热' : '凉爽'; }

	function memTone(p) { return p >= 90 ? 'bad' : p >= 78 ? 'warn' : 'ok'; }
	function memWord(p) { return p >= 90 ? '紧张' : p >= 78 ? '偏紧' : p >= 55 ? '正常' : '充裕'; }

	function useTone(u) { return u >= 90 ? 'bad' : u >= 70 ? 'warn' : u >= 30 ? 'info' : 'ok'; }
	function useWord(u) { return u >= 90 ? '满载' : u >= 70 ? '繁忙' : u >= 30 ? '正常' : '空闲'; }

	/* 常见服务的一句说明（只影响副标题文字） */
	var SVC_DESC = {
		dnsmasq: 'DNS · DHCP',
		odhcpd: 'IPv6 DHCP 服务',
		dropbear: 'SSH 登录',
		uhttpd: 'Web 管理界面',
		rpcd: 'LuCI RPC 后端',
		network: '网络接口配置',
		firewall: 'fw4 防火墙',
		sysntpd: '系统时间同步',
		cron: '计划任务调度',
		ttyd: 'Web 终端',
		honk: '透明代理引擎',
		dae: '透明代理引擎',
		'daed': '透明代理引擎',
		openclash: '代理内核',
		passwall: '代理分流',
		passwall2: '代理分流',
		samba: 'SMB 文件共享',
		docker: '容器运行时',
		nlbwmon: '流量统计',
		mwan3: '多线负载均衡',
		tailscale: '组网隧道',
		ddns: '动态域名'
	};

	/* ---------- ubus JSON-RPC ---------- */

	function rpc(object, method, params) {
		var env = (window.L && L.env) || {};
		var u = env.ubuspath || '/ubus/';
		return fetch(u, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: ++rid,
				method: 'call',
				params: [ env.sessionid || '', object, method, params || {} ]
			})
		}).then(function (r) {
			if (!r.ok) throw new Error('HTTP ' + r.status);
			return r.json();
		}).then(function (j) {
			if (!j || j.error) throw new Error((j && j.error && j.error.message) || 'rpc error');
			if (Array.isArray(j.result)) {
				if (j.result[0] !== 0) throw new Error('ubus ' + object + '.' + method + ' -> ' + j.result[0]);
				return j.result.length > 1 ? j.result[1] : {};
			}
			return j.result || {};
		});
	}

	function rpc0(object, method, params, dflt) {
		return rpc(object, method, params).catch(function () { return dflt; });
	}

	/* 默认路由所在的接口（多线上取 metric 最小的）；没有就找 wan* */
	function upstream(list) {
		var cands = [];
		(list || []).forEach(function (o) {
			if (!o || !o.up) return;
			var def = (o.route || []).some(function (r) { return r && r.target === '0.0.0.0' && +r.mask === 0; });
			if (def) cands.push(o);
		});
		if (!cands.length)
			cands = (list || []).filter(function (o) { return o && o.up && /^wan/.test(o.interface || ''); });
		cands.sort(function (a, b) { return (+a.metric || 0) - (+b.metric || 0); });
		return cands[0] || null;
	}

	function gather() {
		return Promise.all([
			rpc0('system', 'board', {}, {}),
			rpc0('system', 'info', {}, {}),
			rpc0('luci', 'getVersion', {}, {}),
			rpc0('luci', 'getCPUInfo', {}, {}),
			rpc0('luci', 'getCPUUsage', {}, {}),
			rpc0('luci', 'getUnixtime', {}, {}),
			rpc0('luci', 'getOnlineUsers', {}, {}),
			rpc0('luci', 'getMountPoints', {}, { result: [] }),
			rpc0('luci-rpc', 'getDHCPLeases', {}, {}),
			rpc0('network.interface', 'dump', {}, {})
		]).then(function (r) {
			var raw = {
				board: r[0] || {},
				info: r[1] || {},
				ver: r[2] || {},
				cpuinfo: r[3] || {},
				usage: r[4] || {},
				unixtime: (r[5] && r[5].result) || 0,
				online: (r[6] && r[6].onlineusers != null) ? +r[6].onlineusers : null,
				mounts: (r[7] && r[7].result) || [],
				leases: (r[8] && r[8].dhcp_leases) || [],
				ifaces: (r[9] && r[9].interface) || []
			};
			var up = upstream(raw.ifaces);
			var dev = up ? (up.l3_device || up.device || up.interface || '') : '';
			return rpc0(OV_OBJ, 'stats', { dev: dev }, {}).then(function (s) {
				raw.stats = s || {};
				return raw;
			});
		});
	}

	/* ---------- 数据整理 ---------- */

	function model(raw) {
		var board = raw.board || {}, info = raw.info || {}, ver = raw.ver || {};
		var stats = raw.stats || {}, cpu = stats.cpu || {};
		var mem = info.memory || {}, root = info.root || {}, tmp = info.tmp || {}, swap = info.swap || {};
		var fw = stats.fw || {}, nic = stats.nic || {}, conn = stats.conntrack || {};
		var M = {};

		/* CPU 使用率：'24%' -> 24 */
		var u = parseInt(String((raw.usage || {}).cpuusage || '').replace(/[^0-9]/g, ''), 10);
		M.usage = isNaN(u) ? null : u;

		/* 负载 */
		M.loadNum = null;
		if (info.load && info.load.length)
			M.loadNum = (+info.load[0] / 65535).toFixed(2) + ', ' + (+info.load[1] / 65535).toFixed(2) + ', ' + (+info.load[2] / 65535).toFixed(2);

		/* 温度 */
		M.temps = (stats.temps || []).filter(function (t) { return t && t.c != null && +t.c > 0; })
			.map(function (t) { return { label: t.label || '温度', c: +t.c }; });
		M.ptemp = null;
		for (var i = 0; i < M.temps.length; i++) {
			if (/CPU|封装|核心|Core|Package/i.test(M.temps[i].label)) { M.ptemp = M.temps[i]; break; }
		}
		M.ptemp = M.ptemp || M.temps[0] || null;

		/* RAPL 实时功耗（两次采样差值） */
		M.watts = null;
		var rapl = stats.rapl || {};
		if (rapl.uj > 0) {
			var now = Date.now();
			if (st.prevRapl && st.prevRapl.max === +rapl.max) {
				var dt = (now - st.prevRapl.t) / 1000;
				if (dt > 0.5) {
					var duj = +rapl.uj - st.prevRapl.uj;
					if (duj < 0 && rapl.max > 0) duj += +rapl.max;      /* 计数器回绕 */
					if (duj >= 0) M.watts = duj / 1e6 / dt;
				}
			}
			st.prevRapl = { t: now, uj: +rapl.uj, max: +rapl.max };
		} else {
			st.prevRapl = null;
		}
		M.raplPl1 = +rapl.pl1 || 0;
		M.raplPl2 = +rapl.pl2 || 0;

		/* 内存 */
		var tot = +mem.total || 0, free = +mem.free || 0, buf = +mem.buffered || 0,
			cac = +mem.cached || 0, avail = +mem.available || 0;
		var used = Math.max(0, tot - free - buf - cac);
		M.mem = {
			total: tot, free: free, buffered: buf, cached: cac, available: avail,
			used: used, pct: pct(used, tot),
			availPct: pct(avail, tot), bufPct: pct(buf, tot), cacPct: pct(cac, tot)
		};
		M.memTotPct = mem.total ? pct(tot - free, tot) : 0;
		M.swap = { total: +swap.total || 0, free: +swap.free || 0 };

		/* 存储 */
		var storage = [];
		if (root.total) storage.push({ k: '系统分区 (/)', used: (+root.used || 0) * 1024, size: (+root.total || 0) * 1024 });
		if (tmp.total) storage.push({ k: '临时空间 (/tmp)', used: (+tmp.used || 0) * 1024, size: (+tmp.total || 0) * 1024 });
		var SKIP = [ '/rom', '/tmp', '/dev', '/overlay', '/' ];
		(raw.mounts || []).forEach(function (m) {
			if (!m || SKIP.indexOf(m.mount) >= 0) return;
			if (!(+m.size > 0)) return;
			storage.push({ k: (m.device || m.mount) + ' (' + m.mount + ')', used: (+m.size || 0) - (+m.free || 0), size: +m.size || 0 });
		});
		storage = storage.slice(0, 6);
		storage.forEach(function (s) { s.pct = pct(s.used, s.size); });
		M.storage = storage;

		/* 上游接口 */
		M.iface = upstream(raw.ifaces || []);
		M.dev = M.iface ? (M.iface.l3_device || M.iface.device || M.iface.interface || '') : '';
		M.ipv4 = '';
		if (M.iface) {
			var a4 = M.iface['ipv4-address'];
			if (a4 && a4.length) M.ipv4 = a4[0].address + (a4[0].mask && +a4[0].mask < 32 ? '/' + a4[0].mask : '');
		}
		M.ipv6prefix = '';
		if (M.iface) {
			var p6 = M.iface['ipv6-prefix'] || [], pa = M.iface['ipv6-prefix-assignment'] || [];
			if (p6.length && p6[0].address) M.ipv6prefix = p6[0].address + '/' + (p6[0].mask != null ? p6[0].mask : '');
			else if (pa.length && pa[0].address) M.ipv6prefix = pa[0].address + '/' + (pa[0].mask != null ? pa[0].mask : '');
		}

		/* 网卡速率（两次采样差值） */
		var nd = stats.netdev || {}, nowT = Date.now(), rates = {}, prev = st.prevNet;
		Object.keys(nd).forEach(function (k) {
			var cur = nd[k] || {}, o = { rx: 0, tx: 0, rxB: +cur.rx || 0, txB: +cur.tx || 0, rss: +cur.rss || 0, driver: cur.driver || '' };
			if (prev && prev.map && prev.map[k]) {
				var dt = (nowT - prev.t) / 1000;
				if (dt > 0.5) {
					var drx = (+cur.rx || 0) - prev.map[k].rx, dtx = (+cur.tx || 0) - prev.map[k].tx;
					o.rx = drx > 0 ? drx / dt : 0;
					o.tx = dtx > 0 ? dtx / dt : 0;
				}
			}
			rates[k] = o;
		});
		if (Object.keys(nd).length) st.prevNet = { t: nowT, map: nd };
		M.rates = rates;

		/* 网卡列表（不含 lo），上游接口排第一 */
		var ifs = Object.keys(rates).filter(function (k) { return k !== 'lo'; });
		ifs.sort(function (a, b) {
			if (a === M.dev) return -1;
			if (b === M.dev) return 1;
			return (rates[b].rx + rates[b].tx) - (rates[a].rx + rates[a].tx);
		});
		M.iflist = ifs.slice(0, 6).map(function (k) {
			return { name: k, rx: rates[k].rx, tx: rates[k].tx, rxB: rates[k].rxB, txB: rates[k].txB, rss: rates[k].rss, driver: rates[k].driver };
		});

		/* conntrack */
		M.conn = { count: +conn.count || 0, max: +conn.max || 0 };
		M.connPct = pct(M.conn.count, M.conn.max);

		/* 服务 */
		M.services = (stats.services || []).map(function (s) {
			return { name: s.name || '?', running: !!s.running };
		});
		M.svcTot = M.services.length;
		M.svcRun = M.services.filter(function (s) { return s.running; }).length;

		/* 其余 */
		M.fw = fw;
		M.nic = nic;
		M.cpu = cpu;
		M.leases = (raw.leases || []).length;
		M.online = raw.online;

		/* 时间 */
		var lt = +info.localtime || 0, ut = +raw.unixtime || 0;
		if (lt) {
			var d = new Date(lt * 1000);
			var tz = ut ? Math.round((lt - ut) / 3600) : null;
			M.datestr = d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日 '
				+ (tz != null ? 'GMT' + (tz >= 0 ? '+' : '') + tz + ' ' : '')
				+ pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
		} else {
			M.datestr = '—';
		}
		M.uptime = fmtUptime(info.uptime);

		/* 系统卡键值对 */
		var rel = board.release || {};
		var luciversion = [ ver.branch || 'LuCI', ver.revision || '' ].join(' ').trim();
		M.kv = [
			[ '主机名', board.hostname || '—' ],
			[ '型号', board.model || '—' ],
			[ '架构', (raw.cpuinfo && raw.cpuinfo.cpuinfo) || board.system || '—' ],
			[ '目标平台', rel.target || '—' ],
			[ '固件版本', rel.description || luciversion,
				(rel.description ? rel.description + ' / ' : '') + luciversion ],
			[ '内核版本', board.kernel || '—' ],
			[ '本地时间', M.datestr ],
			[ '已运行时长', M.uptime ],
			[ '平均负载', M.loadNum || '—' ],
			[ 'IPv6 前缀', M.ipv6prefix || '—' ]
		];

		return M;
	}

	/* ---------- 渲染 ---------- */

	function pillHtml(text, tone) {
		if (!text) return '';
		return '<span class="ov-pill' + (tone ? ' ' + tone : '') + '">' + esc(text) + '</span>';
	}

	function tileHtml(t) {
		return '<div class="ov-tile">'
			+ '<div class="ov-tile-h"><span class="ov-tt">' + (t.ico || '') + esc(t.title) + '</span>'
			+ pillHtml(t.pill, t.tone) + '</div>'
			+ '<div class="ov-tile-v">' + t.value + '</div>'
			+ '<div class="ov-tile-s" title="' + esc(t.sub || '') + '">' + esc(t.sub || '') + '</div>'
			+ '</div>';
	}

	function barsHtml(rows) {
		var h = '';
		(rows || []).forEach(function (r) {
			var w = Math.max(0, Math.min(100, +r.pct || 0));
			h += '<div class="ov-bar"><div class="ov-bar-t"><span>' + esc(r.k) + '</span><b>' + esc(r.v) + '</b></div>'
				+ '<div class="ov-track"><i class="ov-fill' + (r.tone ? ' ' + r.tone : '') + '" style="width:' + w.toFixed(1) + '%"></i></div></div>';
		});
		return h;
	}

	function linesHtml(rows) {
		var h = '<div class="ov-lines">';
		(rows || []).forEach(function (r) {
			if (!r) return;
			h += '<div class="ov-line"><span class="k">' + esc(r[0]) + '</span>'
				+ '<span class="v"' + (r[2] ? ' title="' + esc(r[2]) + '"' : '') + '>' + esc(r[1]) + '</span></div>';
		});
		return h + '</div>';
	}

	function colHtml(title, pill, tone, body) {
		return '<div class="ov-col"><div class="ov-colh"><span class="ov-colt">' + esc(title) + '</span>'
			+ pillHtml(pill, tone) + '</div>' + body + '</div>';
	}

	function secSys(M) {
		var tiles = [];

		/* 1. 温度·功耗；没有 hwmon/thermal 的机器退化成 CPU 使用率 */
		if (M.ptemp) {
			var tc = M.ptemp.c;
			tiles.push({
				ico: ICONS.temp, title: 'CPU 温度 · 功耗',
				pill: tempWord(tc), tone: tempTone(tc),
				value: tc.toFixed(1) + ' <small>°C</small>' + (M.watts != null ? ' · ' + M.watts.toFixed(1) + ' <small>W</small>' : ''),
				sub: [ M.usage != null ? 'CPU ' + M.usage + '%' : '', M.cpu.governor || '' ].filter(Boolean).join(' · ') || 'hwmon 直采'
			});
		} else {
			tiles.push({
				ico: ICONS.gauge, title: 'CPU 使用率',
				pill: M.usage == null ? '—' : useWord(M.usage), tone: M.usage == null ? 'muted' : useTone(M.usage),
				value: M.usage == null ? '—' : M.usage + ' <small>%</small>',
				sub: [ (M.cpu.cores ? M.cpu.cores + ' 核' : ''), M.loadNum ? '平均负载 ' + M.loadNum.split(', ')[0] : '' ].filter(Boolean).join(' · ')
			});
		}

		/* 2. CPU 实时主频（没有 cpufreq 的机器不显示这块） */
		if (+M.cpu.freq > 0) {
			tiles.push({
				ico: ICONS.speed, title: 'CPU 实时主频',
				pill: M.cpu.governor || '调频', tone: 'info',
				value: comma(M.cpu.freq) + ' <small>MHz</small>',
				sub: [ (+M.cpu.freq_max > 0 ? '上限 ' + comma(M.cpu.freq_max) + ' MHz' : ''), M.cpu.epp || '' ].filter(Boolean).join(' · ')
			});
		}

		/* 3. 上游接口实时吞吐 */
		if (M.iface) {
			var rt = M.rates[M.dev] || { rx: 0, tx: 0 };
			var wan = /^wan/.test(M.iface.interface || '');
			tiles.push({
				ico: ICONS.net, title: wan ? 'WAN 实时吞吐' : '网络实时吞吐',
				pill: M.iface.up ? '在线' : '离线', tone: M.iface.up ? 'ok' : 'bad',
				value: '<em class="ov-dn">↓</em>' + fmtRate(rt.rx) + ' <em class="ov-up">↑</em>' + fmtRate(rt.tx),
				sub: (M.dev || M.iface.interface || '') + (M.ipv4 ? ' · ' + M.ipv4 : '')
			});
		}

		/* 4. 内存已用 */
		tiles.push({
			ico: ICONS.mem, title: '内存已用',
			pill: memWord(M.mem.pct), tone: memTone(M.mem.pct),
			value: M.mem.pct.toFixed(1) + ' <small>%</small>',
			sub: fmtBytes(M.mem.used) + ' / ' + fmtBytes(M.mem.total)
		});

		/* 5. 连接数 · 终端 */
		if (M.conn.max > 0) {
			tiles.push({
				ico: ICONS.conn, title: '连接数 · 终端',
				pill: M.svcTot ? (M.svcRun + '/' + M.svcTot + ' 服务') : '—',
				tone: M.svcTot && M.svcRun === M.svcTot ? 'ok' : (M.svcTot ? 'warn' : 'muted'),
				value: comma(M.conn.count),
				sub: fmtPct(M.connPct) + ' 上限' + (M.online != null ? ' · ' + M.online + ' 台在线' : '')
			});
		}

		var h = '<div class="cbi-section ov-sec ov-sys' + (st.hide.sys ? ' ov-folded' : '') + '">'
			+ secHead('sys', '系统')
			+ '<div class="ov-sbody">'
			+ '<div class="ov-tiles">' + tiles.map(tileHtml).join('') + '</div>'
			+ '<div class="ov-kv">';
		M.kv.forEach(function (p) {
			h += '<div class="ov-kvi"><span class="ov-kvl">' + esc(p[0]) + '</span>'
				+ '<span class="ov-kvv" title="' + esc(p[2] || p[1]) + '">' + esc(p[1]) + '</span></div>';
		});
		h += '</div>'
			+ '<div class="ov-foot"><span class="ov-note">全部指标直采本机 Linux 内核 / hwmon / nftables</span>'
			+ '<span class="ov-act"><a class="ov-btn" href="' + esc(url('admin/status/realtime')) + '">实时信息 →</a>'
			+ '<button type="button" class="ov-btn" data-ov="refresh">刷新</button></span></div>'
			+ '</div></div>';
		return h;
	}

	function secHw(M) {
		/* —— 温度与主动控温 —— */
		var bars1 = M.temps.slice(0, 4).map(function (t) {
			return { k: t.label, v: t.c.toFixed(1) + ' °C', pct: Math.min(100, t.c), tone: tempTone(t.c) };
		});
		if (M.usage != null)
			bars1.push({ k: 'CPU 使用率', v: M.usage + ' %', pct: M.usage, tone: 'info' });

		var wall = '—';
		if (M.raplPl1 > 0 || M.raplPl2 > 0 || M.watts != null) {
			var pl = (M.raplPl1 > 0 ? M.raplPl1 + 'W' : '—') + ' / ' + (M.raplPl2 > 0 ? M.raplPl2 + 'W' : '—');
			wall = pl + (M.watts != null ? ' · 实时 ' + M.watts.toFixed(1) + ' W' : '');
		}
		var lines1 = [
			[ '调频 / EPP 策略', [ M.cpu.governor, M.cpu.epp ].filter(Boolean).join(' · ') || '—' ],
			[ 'RAPL 功耗墙 / 实时', wall ]
		];
		var col1 = colHtml('温度与主动控温',
			M.ptemp ? tempWord(M.ptemp.c) : '无温度传感器',
			M.ptemp ? tempTone(M.ptemp.c) : 'muted',
			barsHtml(bars1) + linesHtml(lines1));

		/* —— 转发引擎与硬件卸载 —— */
		var fw = M.fw || {}, nic = M.nic || {};
		var rss = +nic.rss || 0;
		var nicText = '—';
		if (nic.driver || nic.ethtool) {
			var drv = nic.driver || '—';
			if (nic.ethtool) {
				var flags = [ [ 'TSO', nic.tso ], [ 'GSO', nic.gso ], [ 'GRO', nic.gro ] ];
				var allOn = nic.tso && nic.gso && nic.gro;
				nicText = drv + ' · ' + (allOn ? 'TSO/GSO/GRO 全开'
					: flags.map(function (f) { return f[0] + (f[1] ? '开' : '关'); }).join(' · '));
			} else {
				nicText = drv + ' · 未装 ethtool';
			}
		} else if (nic.phys) {
			nicText = nic.phys + ' · 无驱动信息';
		}
		var lines2 = [
			[ '内核转发引擎', fw.nft ? (fw.fw4 ? 'Linux nftables (fw4)' : 'Linux nftables') : '—' ],
			[ 'Flow Offloading', '软件' + (fw.flow ? '开' : '关') + ' · 硬件' + (fw.flow_hw ? '开' : '关') ],
			[ '多核收包分发', 'Packet Steering ' + (fw.packet_steering ? '已开' + (rss > 1 ? ' · ' + rss + '×RSS' : '') : '未开') ],
			[ '网卡硬件卸载', nicText ]
		];
		var feat = (M.cpu.features || []).slice(0, 6);
		var chips = feat.length
			? '<div class="ov-chips-k">CPU 硬件加解密指令集</div><div class="ov-chips">'
				+ feat.map(function (f) { return '<span class="ov-chip">' + esc(f) + '</span>'; }).join('') + '</div>'
			: '';
		var bars2 = M.conn.max > 0 ? [ {
			k: 'Conntrack 连接追踪',
			v: comma(M.conn.count) + ' / ' + comma(M.conn.max) + ' (' + fmtPct(M.connPct) + ')',
			pct: M.connPct, tone: M.connPct >= 80 ? 'warn' : 'info'
		} ] : [];
		var col2 = colHtml('转发引擎与硬件卸载',
			rss > 1 ? (rss + '× RSS 多队列') : (rss === 1 ? '单队列' : ''),
			'info',
			linesHtml(lines2) + chips + barsHtml(bars2));

		/* —— 核心服务运行矩阵 —— */
		var svc = '<div class="ov-svcs">';
		M.services.forEach(function (s) {
			var d = SVC_DESC[s.name] || '';
			svc += '<div class="ov-svc' + (s.running ? '' : ' down') + '"><span class="dot"></span><span class="tx">'
				+ '<span class="nm">' + esc(s.name) + '</span>'
				+ '<span class="st">' + esc([ d, s.running ? '运行中' : '已停止' ].filter(Boolean).join(' · ')) + '</span>'
				+ '</span></div>';
		});
		svc += '</div>';
		if (!M.services.length) svc = linesHtml([ [ '服务状态', '—' ] ]);

		var iname = M.iface ? (M.iface.interface || '') : '';
		var wan = /^wan/.test(iname);
		var lines3 = [
			[ wan ? 'WAN IPv4' : (iname ? iname + ' IPv4' : 'WAN IPv4'), M.ipv4 || '—' ],
			[ 'IPv6 前缀', M.ipv6prefix || '—' ],
			[ 'DHCP 租约 · 活跃终端', M.leases + ' 租约 · ' + (M.online != null ? M.online + ' 台 ARP 在线' : '—') ]
		];
		var col3 = colHtml('核心服务运行矩阵',
			M.svcTot ? (M.svcRun + '/' + M.svcTot + ' 在线') : '—',
			M.svcTot ? (M.svcRun === M.svcTot ? 'ok' : 'warn') : 'muted',
			svc + linesHtml(lines3));

		return '<div class="cbi-section ov-sec ov-hw' + (st.hide.hw ? ' ov-folded' : '') + '">'
			+ secHead('hw', '硬件温控 · 转发加速 · 核心服务')
			+ '<div class="ov-sbody"><div class="ov-cols">' + col1 + col2 + col3 + '</div></div></div>';
	}

	function secMem(M) {
		/* —— 内存细分状态 —— */
		var m = M.mem;
		var bars1 = [
			{ k: '已用内存（不含可回收缓存）', v: fmtBytes(m.used) + ' / ' + fmtBytes(m.total) + ' (' + fmtPct(m.pct) + ')', pct: m.pct, tone: memTone(m.pct) },
			{ k: '可用总数 (MemAvailable)', v: fmtBytes(m.available) + ' / ' + fmtBytes(m.total) + ' (' + fmtPct(m.availPct) + ')', pct: m.availPct, tone: 'ok' },
			{ k: '已缓冲', v: fmtBytes(m.buffered) + ' / ' + fmtBytes(m.total) + ' (' + fmtPct(m.bufPct) + ')', pct: m.bufPct, tone: 'info' },
			{ k: '已缓存', v: fmtBytes(m.cached) + ' / ' + fmtBytes(m.total) + ' (' + fmtPct(m.cacPct) + ')', pct: m.cacPct, tone: 'info' }
		];
		var lines1 = [
			[ '已用 / 总计', fmtBytes(m.used) + ' / ' + fmtBytes(m.total) ],
			[ '立即可用 MemAvailable', fmtBytes(m.available) ],
			[ '内核空闲 MemFree', fmtBytes(m.free) ],
			[ '缓冲区 / 页缓存', fmtBytes(m.buffered) + ' / ' + fmtBytes(m.cached) ]
		];
		if (M.swap.total > 0)
			lines1.push([ '交换分区 (Swap)', fmtBytes(M.swap.total - M.swap.free) + ' / ' + fmtBytes(M.swap.total) ]);
		var col1 = colHtml('内存细分状态', memWord(m.pct), memTone(m.pct), barsHtml(bars1) + linesHtml(lines1));

		/* —— 存储分区 —— */
		var bars2 = M.storage.map(function (s) {
			return {
				k: s.k,
				v: fmtBytes(s.used) + ' / ' + fmtBytes(s.size) + ' (' + fmtPct(s.pct) + ')',
				pct: s.pct,
				tone: s.pct >= 90 ? 'bad' : s.pct >= 75 ? 'warn' : 'info'
			};
		});
		var rootPct = M.storage.length ? M.storage[0].pct : 0;
		var col2 = colHtml('存储分区', M.storage.length ? fmtPct(rootPct) + ' 已用' : '—',
			M.storage.length ? (rootPct >= 90 ? 'bad' : rootPct >= 75 ? 'warn' : 'ok') : 'muted', barsHtml(bars2));

		/* —— 网络接口实时速率 —— */
		var lines3 = M.iflist.map(function (n) {
			var nm = n.name + (n.driver ? ' · ' + n.driver : '') + (+n.rss > 1 ? ' · ' + n.rss + ' 队列' : '');
			return [ nm, '↓' + fmtRate(n.rx) + '  ↑' + fmtRate(n.tx),
				'累计收 ' + fmtBytes(n.rxB) + ' / 发 ' + fmtBytes(n.txB) ];
		});
		var col3 = colHtml('网络接口实时速率', M.iflist.length ? (M.iflist.length + ' 个接口') : '—', 'info',
			M.iflist.length ? linesHtml(lines3) : linesHtml([ [ '接口', '—' ] ]));

		return '<div class="cbi-section ov-sec ov-mem' + (st.hide.mem ? ' ov-folded' : '') + '">'
			+ secHead('mem', '内存、存储与网络接口')
			+ '<div class="ov-sbody"><div class="ov-cols">' + col1 + col2 + col3 + '</div></div></div>';
	}

	/* 卡头：标题 + 隐藏/显示（状态存 localStorage，5s 重绘后保持） */
	function secHead(key, title) {
		return '<div class="cbi-title ov-sech"><h3>' + esc(title) + '</h3>'
			+ '<button type="button" class="ov-hbtn" data-ov="toggle" data-sec="' + key + '">'
			+ (st.hide[key] ? '显示' : '隐藏') + '</button></div>';
	}

	function paint(M) {
		var dash = document.getElementById('ov-dash');
		if (!dash || !M) return;
		dash.innerHTML = secSys(M) + secHw(M) + secMem(M);
	}

	function render(raw) {
		if (!document.getElementById('ov-dash')) return;
		var M = model(raw);
		st.M = M;
		paint(M);
	}

	/* ---------- 藏掉被替代的四张 stock 卡片 ---------- */

	var HIDE_T = {};
	[ 'System', 'Memory', 'Storage', 'Network' ].forEach(function (k) {
		HIDE_T[k] = 1;
		HIDE_T[tr(k)] = 1;
	});

	function hideStock() {
		var view = document.getElementById('view');
		if (!view) return;
		var kids = view.children;
		for (var i = 0; i < kids.length; i++) {
			var sec = kids[i];
			if (!sec || !sec.classList || !sec.classList.contains('cbi-section')) continue;
			if (sec.classList.contains('ov-sec')) continue;
			var h3 = sec.querySelector('.cbi-title h3');
			if (!h3) continue;
			var t = (h3.firstChild && h3.firstChild.nodeType === 3)
				? h3.firstChild.textContent.trim()
				: h3.textContent.trim();
			if (HIDE_T[t]) sec.classList.add('ov-hide');
		}
	}

	/* ---------- 初始化 / 轮询 ---------- */

	function init() {
		if (st.inited) return true;
		var view = document.getElementById('view');
		if (!view) return false;
		if (view.querySelectorAll(':scope > .cbi-section').length < 3) return false;

		hideStock();
		st.hide = loadHide();
		var dash = document.createElement('div');
		dash.id = 'ov-dash';
		dash.className = 'ov-dash';
		view.insertBefore(dash, view.firstChild);
		dash.addEventListener('click', function (ev) {
			var t = ev.target;
			while (t && t !== dash) {
				if (t.getAttribute) {
					if (t.getAttribute('data-ov') === 'refresh') { tick(); return; }
					if (t.getAttribute('data-ov') === 'toggle') {
						var k = t.getAttribute('data-sec');
						if (k) { st.hide[k] = !st.hide[k]; saveHide(); paint(st.M); }
						return;
					}
				}
				t = t.parentNode;
			}
		});
		document.body.classList.add('ov-on');
		st.inited = true;
		tick();
		return true;
	}

	function tick() {
		if (st.busy) return;
		if (document.hidden) { st.timer = setTimeout(tick, POLL_MS); return; }
		st.busy = true;
		gather().then(function (raw) {
			render(raw);
		}).catch(function () { /* 网络抖动：保留上一次画面 */ })
		.then(function () {
			st.busy = false;
			clearTimeout(st.timer);
			st.ticks++;
			/* 第一轮还没有网卡计数差值，1.2s 后补采一次，让速率立刻出来 */
			st.timer = setTimeout(tick, st.ticks === 1 ? 1200 : POLL_MS);
		});
	}

	function boot() {
		if (init()) return;
		var n = 0;
		var tm = setInterval(function () {
			if (init() || ++n > 60) clearInterval(tm);
		}, 250);
	}

	if (document.readyState === 'loading')
		document.addEventListener('DOMContentLoaded', boot);
	else
		boot();
})();
